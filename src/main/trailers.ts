import type { Trailer, TrailerQuery } from '@shared/types'

// The same secret Settings → Calendar stores for premieres and movie dates.
const TMDB_SECRET = 'calendar.tmdb'
const API = 'https://api.themoviedb.org/3'
const CACHE_MS = 30 * 60_000
const TIMEOUT_MS = 8_000

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>

interface TmdbVideo {
  key?: string
  name?: string
  site?: string
  type?: string
  official?: boolean
  iso_639_1?: string
}

interface TmdbVideosResponse {
  results?: TmdbVideo[]
}

export interface TrailerLibrary {
  remoteTrailers(itemId: string): Promise<{ url: string; name?: string }[]>
}

export interface TrailerSecrets {
  get(name: string): string | null
}

export interface TrailerServiceOptions {
  library: TrailerLibrary
  secrets: TrailerSecrets
  fetchImpl?: FetchImpl
  now?: () => number
  log?: (message: string) => void
}

function validYoutubeId(value: string | null | undefined): string | null {
  return value && /^[A-Za-z0-9_-]{11}$/.test(value) ? value : null
}

/** The video id of a YouTube link, or null for another host or a malformed URL. */
export function youtubeIdFromUrl(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
  if (host === 'youtu.be') return validYoutubeId(parsed.pathname.slice(1).split('/')[0])
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (parsed.pathname === '/watch') return validYoutubeId(parsed.searchParams.get('v'))
    const match = parsed.pathname.match(/^\/(?:embed|v|shorts)\/([^/?#]+)/)
    if (match) return validYoutubeId(match[1])
  }
  return null
}

function isV4Token(key: string): boolean {
  return key.startsWith('eyJ')
}

/**
 * Score a TMDb video for the player. A trailer beats a teaser, an official
 * trailer beats an unofficial one, and English beats another language. A clip,
 * featurette or behind-the-scenes video is never a trailer.
 */
function videoScore(video: TmdbVideo): number {
  const type = video.type === 'Trailer' ? 4 : video.type === 'Teaser' ? 2 : 0
  if (!type) return 0
  return type + (video.official ? 2 : 0) + (video.iso_639_1 === 'en' ? 1 : 0)
}

/**
 * Finds one YouTube trailer for a title. The library is asked first because its
 * metadata providers already resolved the title and may hold a localized
 * trailer; TMDb covers titles outside the library and the keyless sources when
 * the viewer configured a key. Results, including "no trailer", are cached for
 * half an hour so opening the same sheet again is free.
 */
export class TrailerService {
  private readonly cache = new Map<string, { at: number; trailer: Trailer | null }>()

  constructor(private readonly options: TrailerServiceOptions) {}

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private log(message: string): void {
    this.options.log?.(message)
  }

  clear(): void {
    this.cache.clear()
  }

  async find(query: TrailerQuery): Promise<Trailer | null> {
    const key = [
      query.kind,
      query.tmdbId?.trim() ?? '',
      query.itemId ?? '',
      query.seriesId ?? '',
      query.title.trim().toLowerCase()
    ].join('|')
    const cached = this.cache.get(key)
    if (cached && this.now() - cached.at < CACHE_MS) return cached.trailer
    const trailer = await this.resolve(query)
    this.cache.set(key, { at: this.now(), trailer })
    return trailer
  }

  private async resolve(query: TrailerQuery): Promise<Trailer | null> {
    const local = await this.fromLibrary(query)
    if (local) return local
    return this.fromTmdb(query)
  }

  private async fromLibrary(query: TrailerQuery): Promise<Trailer | null> {
    const ids = [...new Set([query.itemId, query.seriesId].filter(Boolean))] as string[]
    for (const id of ids) {
      try {
        const trailers = await this.options.library.remoteTrailers(id)
        for (const trailer of trailers) {
          const youtubeId = youtubeIdFromUrl(trailer.url)
          if (youtubeId) {
            return {
              youtubeId,
              title: trailer.name ?? query.title,
              source: 'jellyfin'
            }
          }
        }
      } catch (error) {
        this.log(`trailer lookup for ${id} failed: ${String(error)}`)
      }
    }
    return null
  }

  private async fromTmdb(query: TrailerQuery): Promise<Trailer | null> {
    const key = this.options.secrets.get(TMDB_SECRET)
    const id = query.tmdbId?.trim()
    if (!key || !id || !/^\d+$/.test(id)) return null
    const kind = query.kind === 'movie' ? 'movie' : 'tv'
    const params = new URLSearchParams({ language: 'en-US' })
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (isV4Token(key)) headers.Authorization = `Bearer ${key}`
    else params.set('api_key', key)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await (this.options.fetchImpl ?? fetch)(
        `${API}/${kind}/${id}/videos?${params.toString()}`,
        { headers, signal: controller.signal }
      )
      if (!response.ok) return null
      const body = (await response.json()) as TmdbVideosResponse
      const videos = (body.results ?? []).filter(
        (video) =>
          video.site === 'YouTube' &&
          Boolean(validYoutubeId(video.key)) &&
          videoScore(video) > 0
      )
      videos.sort((a, b) => videoScore(b) - videoScore(a))
      const best = videos[0]
      if (!best?.key) return null
      return {
        youtubeId: best.key,
        title: best.name ?? query.title,
        source: 'tmdb'
      }
    } catch (error) {
      this.log(`TMDb trailer lookup failed: ${String(error)}`)
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}
