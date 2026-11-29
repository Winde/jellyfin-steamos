import type { CalendarEvent } from '@shared/calendar'
import { isDay } from '@shared/day'

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>

interface TvMazeShow {
  id?: number
  name?: string
  type?: string
  premiered?: string
  weight?: number
  network?: { name?: string } | null
  webChannel?: { name?: string } | null
  image?: { medium?: string; original?: string } | null
  summary?: string | null
  externals?: { thetvdb?: number; themoviedb?: number; imdb?: string } | null
}

interface TvMazeEpisode {
  id?: number
  name?: string
  season?: number
  number?: number
  airdate?: string
  airstamp?: string
  image?: { medium?: string } | null
  show?: TvMazeShow
  _embedded?: { show?: TvMazeShow }
}

export interface TvMazeResult {
  events: CalendarEvent[]
  failed: boolean
  detail: string | null
  /** Latest S01E01 date in the whole schedule, even outside the window. */
  horizon: string | null
}

const CACHE_MS = 6 * 60 * 60_000
const TIMEOUT_MS = 15_000

function text(value: string | null | undefined): string | null {
  if (!value) return null
  const plain = value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return plain ? plain.slice(0, 220) : null
}

/**
 * New-series and new-season starts from TVmaze's full schedule. No key, no
 * account. The endpoint is several MB and cached by TVmaze for 24 hours, so
 * this client caches it too and filters it per month.
 */
export class TvMazeSource {
  private cache: { at: number; episodes: TvMazeEpisode[] } | null = null
  private loading: Promise<TvMazeEpisode[]> | null = null

  constructor(
    private readonly options: {
      fetchImpl?: FetchImpl
      now?: () => number
    } = {}
  ) {}

  clear(): void {
    this.cache = null
  }

  /** New-series and new-season starts in the window. */
  async starts(window: { from: string; to: string }): Promise<TvMazeResult> {
    try {
      const episodes = await this.load()
      const seen = new Set<string>()
      const events: CalendarEvent[] = []
      let horizon: string | null = null
      for (const episode of episodes) {
        if (episode.number !== 1) continue
        const season = episode.season ?? 1
        if (season < 1) continue
        const day = episode.airdate
        if (!day || !isDay(day)) continue
        if (!horizon || day > horizon) horizon = day
        if (day < window.from || day > window.to) continue
        const show = episode._embedded?.show ?? episode.show
        if (!show?.id || !show.name) continue
        const tmdb = show.externals?.themoviedb ? String(show.externals.themoviedb) : undefined
        const tvdb = show.externals?.thetvdb ? String(show.externals.thetvdb) : undefined
        const imdb = show.externals?.imdb ?? undefined
        // One card per show per season, even if the feed repeats an entry.
        const showKey = tmdb ? `tmdb:${tmdb}` : tvdb ? `tvdb:${tvdb}` : `tvmaze:${show.id}`
        const dedupe = `${showKey}:s${season}`
        if (seen.has(dedupe)) continue
        seen.add(dedupe)
        const service = show.webChannel?.name ?? show.network?.name ?? null
        events.push({
          id: `tvmaze:${show.id}:s${season}`,
          showId: `tvmaze:${show.id}`,
          ids: { tmdb, tvdb, imdb, tvmaze: String(show.id) },
          unit: 'series',
          title: show.name,
          subtitle: season === 1 ? 'New series' : `New season ${season}`,
          image: episode.image?.medium ?? null,
          poster: show.image?.medium ?? show.image?.original ?? null,
          day,
          status: 'outside',
          sources: ['tvmaze'],
          importance: show.weight ?? 0,
          service: service ? { id: `name:${service.toLowerCase()}`, name: service } : null,
          season,
          episode: 1,
          episodeCount: 1,
          isPremiere: season === 1,
          note: text(show.summary)
        })
      }
      return { events, failed: false, detail: null, horizon }
    } catch (error) {
      const detail =
        error instanceof Error && error.name === 'AbortError'
          ? 'TVmaze did not answer in time.'
          : 'TVmaze could not be reached.'
      return { events: [], failed: true, detail, horizon: null }
    }
  }

  private async load(): Promise<TvMazeEpisode[]> {
    if (this.cache && this.now() - this.cache.at < CACHE_MS) return this.cache.episodes
    if (this.loading) return this.loading
    this.loading = this.fetch()
      .then((episodes) => {
        this.cache = { at: this.now(), episodes }
        return episodes
      })
      .finally(() => {
        this.loading = null
      })
    return this.loading
  }

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  private async fetch(): Promise<TvMazeEpisode[]> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await (this.options.fetchImpl ?? fetch)('https://api.tvmaze.com/schedule/full', {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'JellyfinTV/0.10 (calendar)'
        },
        signal: controller.signal
      })
      if (!response.ok) throw new Error(`TVmaze returned ${response.status}.`)
      const body = (await response.json()) as TvMazeEpisode[]
      return Array.isArray(body) ? body : []
    } finally {
      clearTimeout(timer)
    }
  }
}
