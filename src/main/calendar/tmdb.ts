import type { CalendarEvent } from '@shared/calendar'
import { TMDB_PREMIERE_NETWORKS } from '@shared/calendar'
import { isDay } from '@shared/day'

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>

interface TmdbShow {
  id?: number
  name?: string
  first_air_date?: string
  poster_path?: string | null
  overview?: string
}

interface TmdbResponse {
  results?: TmdbShow[]
  status_message?: string
}

export interface TmdbResult {
  events: CalendarEvent[]
  failed: boolean
  detail: string | null
}

const CACHE_MS = 6 * 60 * 60_000
const TIMEOUT_MS = 10_000

function isV4Token(key: string): boolean {
  return key.startsWith('eyJ')
}

function posterUrl(path: string | null | undefined): string | null {
  return path ? `https://image.tmdb.org/t/p/w500${path}` : null
}

/**
 * Series premieres from TMDb's discover endpoint, one call per selected
 * network. Results are series-level by design: episode lists for shows nobody
 * follows are expensive and add no value to a premiere calendar.
 */
export class TmdbSource {
  private cache = new Map<string, { at: number; events: CalendarEvent[] }>()

  constructor(
    private readonly options: {
      fetchImpl?: FetchImpl
      now?: () => number
    } = {}
  ) {}

  private now(): number {
    return this.options.now?.() ?? Date.now()
  }

  clear(): void {
    this.cache.clear()
  }

  async premieres(
    window: { from: string; to: string },
    key: string
  ): Promise<TmdbResult> {
    const results = await Promise.all(
      TMDB_PREMIERE_NETWORKS.map((network) => this.network(network.id, window, key))
    )
    const events = results.flatMap((result) => result.events)
    const failed = results.some((result) => result.failed)
    const detail = results.find((result) => result.detail)?.detail ?? null
    return { events, failed, detail }
  }

  private async network(
    networkId: string,
    window: { from: string; to: string },
    key: string
  ): Promise<{ events: CalendarEvent[]; failed: boolean; detail: string | null }> {
    const cacheKey = `${networkId}:${window.from}:${window.to}`
    const cached = this.cache.get(cacheKey)
    if (cached && this.now() - cached.at < CACHE_MS) {
      return { events: cached.events, failed: false, detail: null }
    }

    const name =
      TMDB_PREMIERE_NETWORKS.find((network) => network.id === networkId)?.name ?? 'Network'
    const params = new URLSearchParams({
      with_networks: networkId,
      'first_air_date.gte': window.from,
      'first_air_date.lte': window.to,
      sort_by: 'popularity.desc',
      include_null_first_air_dates: 'false',
      language: 'en-US',
      page: '1'
    })
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (isV4Token(key)) headers.Authorization = `Bearer ${key}`
    else params.set('api_key', key)

    const url = `https://api.themoviedb.org/3/discover/tv?${params.toString()}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await (this.options.fetchImpl ?? fetch)(url, {
        headers,
        signal: controller.signal
      })
      if (!response.ok) {
        const detail =
          response.status === 401
            ? 'TMDb rejected the API key.'
            : `TMDb returned ${response.status}.`
        return { events: [], failed: true, detail }
      }
      const body = (await response.json()) as TmdbResponse
      const events: CalendarEvent[] = []
      for (const show of body.results ?? []) {
        const day = show.first_air_date
        if (!show.id || !show.name || !day || !isDay(day)) continue
        events.push({
          id: `tmdb:${show.id}`,
          showId: `tmdb:${show.id}`,
          unit: 'series',
          title: show.name,
          subtitle: 'New series',
          image: null,
          poster: posterUrl(show.poster_path),
          day,
          // The merge step turns this into `available` or `upcoming`/`outside`.
          status: 'outside',
          sources: ['tmdb'],
          service: { id: networkId, name },
          season: 1,
          episode: 1,
          isPremiere: true,
          episodeCount: 1,
          note: show.overview ? show.overview.slice(0, 240) : null
        })
      }
      this.cache.set(cacheKey, { at: this.now(), events })
      return { events, failed: false, detail: null }
    } catch (error) {
      const detail =
        error instanceof Error && error.name === 'AbortError'
          ? 'TMDb did not answer in time.'
          : 'TMDb could not be reached.'
      return { events: [], failed: true, detail }
    } finally {
      clearTimeout(timer)
    }
  }
}
