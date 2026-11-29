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
  popularity?: number
}

interface TmdbResponse {
  results?: TmdbShow[]
  status_message?: string
}

interface TmdbMovie {
  id?: number
  title?: string
  release_date?: string
  poster_path?: string | null
  overview?: string
  popularity?: number
}

interface TmdbMovieResponse {
  results?: TmdbMovie[]
  total_pages?: number
  status_message?: string
}

interface TmdbReleaseDatesResponse {
  results?: {
    iso_3166_1?: string
    release_dates?: { release_date?: string; type?: number }[]
  }[]
}

export interface TmdbResult {
  events: CalendarEvent[]
  failed: boolean
  detail: string | null
}

const API = 'https://api.themoviedb.org/3'
const CACHE_MS = 6 * 60 * 60_000
const RELEASE_CACHE_MS = 7 * 24 * 60 * 60_000
const TIMEOUT_MS = 10_000
/** The most popular candidates per month; enough for a readable "notable" view. */
const MOVIE_PAGES = 3
/** Release-date lookups run in small batches to stay under TMDb's rate limit. */
const MOVIE_CONCURRENCY = 6

function isV4Token(key: string): boolean {
  return key.startsWith('eyJ')
}

function posterUrl(path: string | null | undefined): string | null {
  return path ? `https://image.tmdb.org/t/p/w500${path}` : null
}

/**
 * TMDb series premieres and US digital film releases. Series results are
 * series-level by design: episode lists for shows nobody follows are expensive
 * and add no value to a premiere calendar. Film cards are day-level and use the
 * first type-4 Digital date, not the primary/theatrical date: a later re-release
 * on another service does not bring the film back into the calendar.
 */
export class TmdbSource {
  private cache = new Map<string, { at: number; events: CalendarEvent[] }>()
  private movieCache = new Map<
    string,
    { at: number; movies: TmdbMovie[]; totalPages: number }
  >()
  private releaseCache = new Map<string, { at: number; dates: string[] }>()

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
    this.movieCache.clear()
    this.releaseCache.clear()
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

  /**
   * US digital releases for films. Discover gives the candidates; the date on a
   * discover row is the primary release date, not necessarily the Digital one,
   * so each candidate is checked against its own release dates. Only the first
   * type-4 date is used: a film that was rentable earlier is not a new release
   * when a later service picks it up. A first digital date inside the window
   * therefore becomes a card; films already out or not yet out stay out.
   */
  async movies(
    window: { from: string; to: string },
    key: string,
    today: string,
    region = 'US'
  ): Promise<TmdbResult> {
    const candidates = new Map<number, TmdbMovie>()
    let failed = false
    let detail: string | null = null

    for (let page = 1; page <= MOVIE_PAGES; page += 1) {
      const result = await this.moviePage(page, window, key, region)
      if (result.failed) {
        failed = true
        detail = result.detail
        if (page === 1) return { events: [], failed: true, detail }
        break
      }
      for (const movie of result.movies) {
        if (movie.id && movie.title && !candidates.has(movie.id)) {
          candidates.set(movie.id, movie)
        }
      }
      if (result.totalPages <= page || !result.movies.length) break
    }

    const events: CalendarEvent[] = []
    const items = [...candidates.values()]
    for (let index = 0; index < items.length; index += MOVIE_CONCURRENCY) {
      const batch = await Promise.all(
        items.slice(index, index + MOVIE_CONCURRENCY).map(
          async (movie): Promise<CalendarEvent | null> => {
            if (!movie.id || !movie.title) return null
            const dates = await this.releaseDates(movie.id, key, region)
            const day = dates[0]
            if (!day || day < window.from || day > window.to) return null
            return {
              id: `tmdb:movie:${movie.id}:${day}`,
              showId: `movie:${movie.id}`,
              ids: { tmdb: String(movie.id) },
              unit: 'movie',
              title: movie.title,
              subtitle: 'Digital release',
              image: null,
              poster: posterUrl(movie.poster_path),
              day,
              status: day > today ? 'upcoming' : 'outside',
              sources: ['tmdb'],
              importance: movie.popularity ?? 0,
              service: null,
              season: null,
              episode: null,
              episodeCount: 1,
              isPremiere: false,
              note: movie.overview ? movie.overview.slice(0, 240) : null
            }
          }
        )
      )
      for (const event of batch) if (event) events.push(event)
    }

    events.sort((a, b) => (a.day === b.day ? a.title.localeCompare(b.title) : a.day < b.day ? -1 : 1))
    return { events, failed, detail }
  }

  private auth(params: URLSearchParams, key: string): Record<string, string> {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (isV4Token(key)) headers.Authorization = `Bearer ${key}`
    else params.set('api_key', key)
    return headers
  }

  private async moviePage(
    page: number,
    window: { from: string; to: string },
    key: string,
    region: string
  ): Promise<{
    movies: TmdbMovie[]
    totalPages: number
    failed: boolean
    detail: string | null
  }> {
    const cacheKey = `movie:${region}:${window.from}:${window.to}:${page}`
    const cached = this.movieCache.get(cacheKey)
    if (cached && this.now() - cached.at < CACHE_MS) {
      return { movies: cached.movies, totalPages: cached.totalPages, failed: false, detail: null }
    }

    const params = new URLSearchParams({
      with_release_type: '4',
      region,
      'release_date.gte': window.from,
      'release_date.lte': window.to,
      sort_by: 'popularity.desc',
      include_adult: 'false',
      language: 'en-US',
      page: String(page)
    })
    const headers = this.auth(params, key)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await (this.options.fetchImpl ?? fetch)(
        `${API}/discover/movie?${params.toString()}`,
        { headers, signal: controller.signal }
      )
      if (!response.ok) {
        const detail =
          response.status === 401
            ? 'TMDb rejected the API key.'
            : `TMDb returned ${response.status}.`
        return { movies: [], totalPages: 0, failed: true, detail }
      }
      const body = (await response.json()) as TmdbMovieResponse
      const movies = (body.results ?? []).filter(
        (movie): movie is TmdbMovie & { id: number; title: string } =>
          Boolean(movie.id && movie.title)
      )
      const totalPages = body.total_pages ?? 1
      this.movieCache.set(cacheKey, { at: this.now(), movies, totalPages })
      return { movies, totalPages, failed: false, detail: null }
    } catch (error) {
      const detail =
        error instanceof Error && error.name === 'AbortError'
          ? 'TMDb did not answer in time.'
          : 'TMDb could not be reached.'
      return { movies: [], totalPages: 0, failed: true, detail }
    } finally {
      clearTimeout(timer)
    }
  }

  /** US Digital (type 4) dates for one film, oldest first, cached for a week. */
  private async releaseDates(id: number, key: string, region: string): Promise<string[]> {
    const cacheKey = `${region}:${id}`
    const cached = this.releaseCache.get(cacheKey)
    if (cached && this.now() - cached.at < RELEASE_CACHE_MS) return cached.dates

    const params = new URLSearchParams({ language: 'en-US' })
    const headers = this.auth(params, key)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const response = await (this.options.fetchImpl ?? fetch)(
        `${API}/movie/${id}/release_dates?${params.toString()}`,
        { headers, signal: controller.signal }
      )
      if (!response.ok) return []
      const body = (await response.json()) as TmdbReleaseDatesResponse
      const entry = (body.results ?? []).find((row) => row.iso_3166_1 === region)
      const dates = [
        ...new Set(
          (entry?.release_dates ?? [])
            .filter((row) => row.type === 4 && typeof row.release_date === 'string')
            .map((row) => (row.release_date as string).slice(0, 10))
            .filter(isDay)
        )
      ].sort()
      this.releaseCache.set(cacheKey, { at: this.now(), dates })
      return dates
    } catch {
      return []
    } finally {
      clearTimeout(timer)
    }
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
    const headers = this.auth(params, key)
    const url = `${API}/discover/tv?${params.toString()}`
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
          importance: show.popularity ?? 0,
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
