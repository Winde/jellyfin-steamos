import type {
  CalendarDay,
  CalendarDigest,
  CalendarEvent,
  CalendarFeed,
  CalendarHiddenEntry,
  CalendarInterest,
  CalendarNetwork,
  CalendarView,
  SourceStatus
} from '@shared/calendar'
import { visibleStatuses } from '@shared/calendar'
import type { Settings } from '@shared/types'
import { addDays, dayRange, isDay, localDay, monthEnd, monthKeysBetween, monthStart } from '@shared/day'
import type { BaseItem } from '../jellyfin/types'
import { CalendarStore, type CalendarMonth } from './cache'
import { groupByShowPerDay } from './group'
import type { CalendarHiddenStore } from './hidden'
import type { CalendarInterestStore } from './interest'
import { toLibraryEvents, type SeriesIds } from './library'
import { mergeCalendarEvents, type SeriesRef } from './merge'
import { TmdbSource } from './tmdb'
import { TvMazeSource } from './tvmaze'

const TMDB_SECRET = 'calendar.tmdb'
const MONTH_CACHE_MS = 5 * 60_000
const DIGEST_WINDOW_DAYS = 28
const DIGEST_MAX_DAYS = 14

export interface CalendarLibrary {
  currentServerUrl(): string
  calendarLibraryEpisodes(
    from: string,
    to: string
  ): Promise<{ owned: BaseItem[]; virtual: BaseItem[] }>
  calendarSeriesProviders(): Promise<SeriesRef[]>
}

export interface CalendarSettingsReader {
  get(): Settings
}

export interface CalendarSecretReader {
  get(name: string): string | null
  set(name: string, value: string | null): void
}

export interface CalendarServiceOptions {
  library: CalendarLibrary
  settings: CalendarSettingsReader
  store: CalendarStore
  hidden: CalendarHiddenStore
  interest: CalendarInterestStore
  secrets: CalendarSecretReader
  /** `serverId:userId`, or null when signed out. */
  scope: () => string | null
  /** Series the viewer stopped in this client; their events are hidden. */
  stopped: (scope: string) => ReadonlySet<string>
  now?: () => Date
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
  log?: (message: string) => void
  /** Called once after refreshes that a Home digest asked for have landed. */
  onReady?: () => void
}

interface MonthResult {
  month: CalendarMonth
  stale: boolean
}

function dedupeItems(items: readonly BaseItem[]): BaseItem[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    if (!item.Id || seen.has(item.Id)) return false
    seen.add(item.Id)
    return true
  })
}

function mergeSources(statuses: readonly SourceStatus[]): SourceStatus[] {
  const byId = new Map<SourceStatus['id'], SourceStatus>()
  for (const status of statuses) byId.set(status.id, status)
  return [...byId.values()]
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function matchesInterest(entry: CalendarInterest, event: CalendarEvent): boolean {
  if (entry.id === event.showId || entry.id === event.id) return true
  if (entry.ids && event.ids) {
    for (const key of ['tmdb', 'tvdb', 'imdb', 'tvmaze'] as const) {
      if (entry.ids[key] && event.ids[key] && entry.ids[key] === event.ids[key]) return true
    }
  }
  return normalizeTitle(entry.title) === normalizeTitle(event.title)
}

/**
 * Owns the calendar window, sources, merge and cache. Data is stored per
 * month, so paging months and the Home digest never fight over one slot.
 */
export class CalendarService {
  private readonly tmdb: TmdbSource
  private readonly tvmaze: TvMazeSource
  private readonly flights = new Map<string, Promise<CalendarMonth>>()
  private readonly pendingNotify = new Set<string>()

  constructor(private readonly options: CalendarServiceOptions) {
    this.tmdb = new TmdbSource({ fetchImpl: options.fetchImpl, now: () => this.now().getTime() })
    this.tvmaze = new TvMazeSource({ fetchImpl: options.fetchImpl, now: () => this.now().getTime() })
  }

  private now(): Date {
    return this.options.now?.() ?? new Date()
  }

  private requireScope(): string {
    const scope = this.options.scope()
    if (!scope) throw new Error('Sign in first.')
    return scope
  }

  private hasTmdb(): boolean {
    return Boolean(this.options.secrets.get(TMDB_SECRET))
  }

  private defaultSources(settings: Settings): SourceStatus[] {
    return [
      { id: 'library', label: 'Jellyfin library', state: 'ready', detail: null },
      {
        id: 'tvmaze',
        label: 'TVmaze schedule',
        state: settings.calendar.tvmaze ? 'ready' : 'off',
        detail: settings.calendar.tvmaze ? null : 'Turned off in Settings'
      },
      {
        id: 'tmdb',
        label: 'TMDb',
        state: this.hasTmdb() ? 'ready' : 'off',
        detail: this.hasTmdb()
          ? null
          : 'Optional: add a key for premieres and movie digital dates.'
      }
    ]
  }

  async feed(range: { from: string; to: string; view: CalendarView }): Promise<CalendarFeed> {
    const scope = this.requireScope()
    const settings = this.options.settings.get()
    const today = localDay(this.now())
    const from = isDay(range.from) ? range.from : today
    const to = isDay(range.to) && range.to >= from ? range.to : addDays(from, 30)
    const keys = monthKeysBetween(from, to)
    const results = await Promise.all(
      keys.map((key) => this.ensureMonth(scope, key, settings))
    )
    const events = this.visibleEvents(
      scope,
      settings,
      this.annotate(
        scope,
        results.flatMap((result) => result.month.events)
      )
    )
    const grouped = groupByShowPerDay(this.annotate(scope, events), range.view).filter(
      (event) => event.day >= from && event.day <= to
    )
    const sources = mergeSources(results.flatMap((result) => result.month.sources))
    const savedAt = Math.max(...results.map((result) => result.month.savedAt), 0)

    return {
      from,
      to,
      view: range.view,
      days: dayRange(from, to)
        .map((day) => ({
          day,
          events: grouped.filter((event) => event.day === day)
        }))
        .filter((day) => day.events.length > 0),
      sources: sources.length ? sources : this.defaultSources(settings),
      generatedAt: new Date(savedAt || Date.now()).toISOString(),
      stale: results.some((result) => result.stale)
    }
  }

  /**
   * The Home shelf reads months it already has. Missing or stale months start a
   * refresh in the background; Home never waits for TVmaze or TMDb. `next` is
   * the first day a later batch should ask for.
   */
  async digest(): Promise<CalendarDigest | null> {
    return this.digestFrom({ waitForMissing: false })
  }

  /**
   * The next day-card batch for Home's Upcoming strip. Unlike the first read,
   * this one waits for a month that is not cached yet: the viewer reached the
   * end of the strip and is looking at its skeletons.
   */
  async digestPage(from: string): Promise<CalendarDigest | null> {
    const today = localDay(this.now())
    const start = isDay(from) && from >= today ? from : today
    return this.digestFrom({ from: start, waitForMissing: true })
  }

  private async digestFrom(options: {
    from?: string
    waitForMissing: boolean
  }): Promise<CalendarDigest | null> {
    const scope = this.options.scope()
    const settings = this.options.settings.get()
    if (!scope || !settings.calendar.enabled) return null
    const today = localDay(this.now())
    const from = options.from ?? today
    const to = addDays(from, DIGEST_WINDOW_DAYS - 1)
    const keys = monthKeysBetween(from, to)
    const cached = new Map<string, CalendarMonth>()
    const awaiting: Promise<void>[] = []

    for (const key of keys) {
      const month = this.options.store.month(scope, key)
      if (month) cached.set(key, month)
      if (!month || Date.now() - month.savedAt > MONTH_CACHE_MS) {
        const flight = this.flightKey(scope, key)
        if (options.waitForMissing && !month) {
          // A batch the viewer asked for can wait; a source failure must not
          // hold up the rest of the strip.
          awaiting.push(
            this.refreshMonth(scope, key, settings)
              .then((refreshed) => {
                cached.set(key, refreshed)
              })
              .catch(() => undefined)
          )
        } else {
          // The first paint never waits. Once the refresh lands, Home hears
          // `onReady` and reads the row again.
          this.pendingNotify.add(flight)
          void this.refreshMonth(scope, key, settings).catch(() => undefined)
        }
      }
    }
    if (awaiting.length) await Promise.all(awaiting)
    if (!cached.size) return null

    const days: CalendarDigest['days'] = []
    let next: string | null = null
    for (let index = 0; index < DIGEST_WINDOW_DAYS; index += 1) {
      const day = addDays(from, index)
      const month = cached.get(day.slice(0, 7))
      if (!month) continue
      const onDay = month.events.filter((event) => event.day === day)
      if (!onDay.length) continue
      const grouped = this.homeEvents(scope, settings, onDay)
      if (!grouped.length) continue
      if (days.length >= DIGEST_MAX_DAYS) {
        next = day
        break
      }
      const images: string[] = []
      const followed: boolean[] = []
      const seen = new Set<string>()
      for (const event of grouped) {
        const image = event.poster ?? event.image
        if (!image || seen.has(image)) continue
        seen.add(image)
        images.push(image)
        followed.push(Boolean(event.interested))
        if (images.length === 2) break
      }
      days.push({
        day,
        count: grouped.length,
        images,
        followed,
        following: grouped.filter((event) => event.interested).length
      })
    }
    if (!next) next = addDays(from, DIGEST_WINDOW_DAYS)
    return { days, next }
  }

  /**
   * One day for the Home day sheet. Reads the cached month only, so opening a
   * card never waits for a source refresh, and applies the Home digest's own
   * rule so the sheet lists exactly the releases its card counted.
   */
  dayView(day: string): CalendarDay | null {
    const scope = this.options.scope()
    const settings = this.options.settings.get()
    if (!scope || !settings.calendar.enabled || !isDay(day)) return null
    const month = this.options.store.month(scope, day.slice(0, 7))
    if (!month) return null
    const events = this.homeEvents(
      scope,
      settings,
      month.events.filter((event) => event.day === day)
    )
    return events.length ? { day, events } : null
  }

  async sources(): Promise<SourceStatus[]> {
    const scope = this.options.scope()
    const settings = this.options.settings.get()
    const cached = scope ? this.options.store.months(scope) : {}
    const statuses = mergeSources(
      Object.values(cached).flatMap((month) => month.sources)
    )
    return statuses.length ? statuses : this.defaultSources(settings)
  }

  hidden(): CalendarHiddenEntry[] {
    return this.options.hidden.list(this.requireScope())
  }

  interest(): CalendarInterest[] {
    return this.options.interest.list(this.requireScope())
  }

  setInterest(entry: CalendarInterest, on: boolean): CalendarInterest[] {
    return this.options.interest.set(this.requireScope(), entry, on)
  }

  hide(entry: CalendarHiddenEntry): CalendarHiddenEntry[] {
    const scope = this.requireScope()
    const list = this.options.hidden.hide(scope, entry)
    this.options.store.clear()
    return list
  }

  unhide(id: string): CalendarHiddenEntry[] {
    const scope = this.requireScope()
    const list = this.options.hidden.unhide(scope, id)
    this.options.store.clear()
    return list
  }

  async setTmdbKey(key: string | null): Promise<SourceStatus> {
    this.options.secrets.set(TMDB_SECRET, key)
    this.options.store.clear()
    this.tmdb.clear()
    const settings = this.options.settings.get()
    return (
      this.defaultSources(settings).find((source) => source.id === 'tmdb') ?? {
        id: 'tmdb',
        label: 'TMDb',
        state: 'off',
        detail: null
      }
    )
  }

  hasTmdbKey(): boolean {
    return this.hasTmdb()
  }

  clearCache(): void {
    this.options.store.clear()
    this.tmdb.clear()
    this.tvmaze.clear()
  }

  /** A library change means cached months may have gained or lost episodes. */
  invalidate(): void {
    this.options.store.clear()
  }

  /**
   * The Home shelf's set for one or more days: visible statuses and titles,
   * then one card per show per day, then the shelf's own rule. The month screen
   * can show more; a Home day card and its sheet must agree.
   */
  private homeEvents(
    scope: string,
    settings: Settings,
    events: readonly CalendarEvent[]
  ): CalendarEvent[] {
    return groupByShowPerDay(
      this.annotate(scope, this.visibleEvents(scope, settings, events)),
      'all'
    ).filter((event) => {
      if (event.unit === 'movie') return Boolean(event.interested)
      return (
        settings.calendar.homePremieres ||
        Boolean(event.interested) ||
        Boolean(event.seriesId) ||
        event.sources.includes('library')
      )
    })
  }

  private visibleEvents(
    scope: string,
    settings: Settings,
    events: readonly CalendarEvent[]
  ): CalendarEvent[] {
    const hidden = this.options.hidden.ids(scope)
    const stopped = this.options.stopped(scope)
    const statuses = visibleStatuses(settings.calendar)
    const hiddenNetworks = new Set(
      settings.calendar.hiddenNetworks.map((name) => name.toLowerCase())
    )
    return events.filter((event) => {
      if (!statuses.has(event.status)) return false
      if (event.showId && hidden.has(event.showId)) return false
      if (event.seriesId && stopped.has(event.seriesId)) return false
      // The network filter applies to titles outside the library. An explicit
      // "Add to Upcoming" overrides it, and your own episodes always stay.
      // Films have no network, so the filter never hides them.
      if (
        hiddenNetworks.size &&
        event.unit !== 'movie' &&
        !event.sources.includes('library') &&
        !event.interested
      ) {
        const name = event.service?.name?.toLowerCase()
        if (name && hiddenNetworks.has(name)) return false
      }
      return true
    })
  }

  private annotate(scope: string, events: CalendarEvent[]): CalendarEvent[] {
    const interests = this.options.interest.list(scope)
    if (!interests.length) return events
    return events.map((event) =>
      interests.some((entry) => matchesInterest(entry, event))
        ? { ...event, interested: true }
        : event
    )
  }

  /** Networks present in cached months, for the Settings toggles. */
  networks(): CalendarNetwork[] {
    const scope = this.options.scope()
    if (!scope) return []
    const counts = new Map<string, CalendarNetwork>()
    for (const month of Object.values(this.options.store.months(scope))) {
      for (const event of month.events) {
        const name = event.service?.name
        if (!name) continue
        const key = name.toLowerCase()
        const entry = counts.get(key)
        if (entry) entry.count += 1
        else counts.set(key, { name, count: 1 })
      }
    }
    return [...counts.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name)
    )
  }

  private flightKey(scope: string, month: string): string {
    return `${scope}|${month}`
  }

  private async ensureMonth(
    scope: string,
    key: string,
    settings: Settings
  ): Promise<MonthResult> {
    const cached = this.options.store.month(scope, key)
    if (cached && Date.now() - cached.savedAt < MONTH_CACHE_MS) {
      return { month: cached, stale: false }
    }
    try {
      return { month: await this.refreshMonth(scope, key, settings), stale: false }
    } catch (error) {
      if (cached) {
        this.options.log?.(`calendar ${key} refresh failed, serving cache: ${String(error)}`)
        return { month: cached, stale: true }
      }
      throw error
    }
  }

  private refreshMonth(
    scope: string,
    key: string,
    settings: Settings
  ): Promise<CalendarMonth> {
    const flight = this.flightKey(scope, key)
    const existing = this.flights.get(flight)
    if (existing) return existing
    const work = this.doRefreshMonth(scope, key, settings)
      .then((month) => {
        if (this.pendingNotify.delete(flight)) this.options.onReady?.()
        return month
      })
      .finally(() => {
        this.flights.delete(flight)
      })
    this.flights.set(flight, work)
    return work
  }

  private async doRefreshMonth(
    scope: string,
    key: string,
    settings: Settings
  ): Promise<CalendarMonth> {
    const today = localDay(this.now())
    const from = monthStart(key)
    const to = monthEnd(key)
    const tmdbKey = this.options.secrets.get(TMDB_SECRET)
    const useTvMaze = settings.calendar.tvmaze

    const [libraryItems, series] = await Promise.all([
      this.options.library.calendarLibraryEpisodes(from, to),
      useTvMaze || tmdbKey
        ? this.options.library.calendarSeriesProviders().catch(() => [] as SeriesRef[])
        : Promise.resolve([] as SeriesRef[])
    ])
    const idsBySeries = new Map<string, SeriesIds>(
      series.map((show) => [show.id, { tmdb: show.tmdb, tvdb: show.tvdb, imdb: show.imdb }])
    )
    const items = dedupeItems([...libraryItems.owned, ...libraryItems.virtual])
    const serverUrl = this.options.library.currentServerUrl()
    const libraryEvents = toLibraryEvents(serverUrl, items, today, idsBySeries)

    const external: CalendarEvent[] = []
    const sources: SourceStatus[] = [
      {
        id: 'library',
        label: 'Jellyfin library',
        state: 'ready',
        detail: `${new Set(libraryEvents.map((event) => event.seriesId).filter(Boolean)).size} shows`
      }
    ]

    if (useTvMaze) {
      const result = await this.tvmaze.starts({ from, to })
      external.push(...result.events)
      sources.push({
        id: 'tvmaze',
        label: 'TVmaze schedule',
        state: result.failed ? 'error' : 'ready',
        detail: result.failed
          ? result.detail
          : `${result.events.length} starts${
              result.horizon ? ` · latest announced ${result.horizon}` : ''
            }`
      })
    } else {
      sources.push({
        id: 'tvmaze',
        label: 'TVmaze schedule',
        state: 'off',
        detail: 'Turned off in Settings'
      })
    }

    let movieEvents: CalendarEvent[] = []
    if (tmdbKey) {
      const [premieres, movies] = await Promise.all([
        this.tmdb.premieres({ from, to }, tmdbKey),
        this.tmdb.movies({ from, to }, tmdbKey, today, 'US')
      ])
      external.push(...premieres.events)
      movieEvents = movies.events
      const failed = premieres.failed || movies.failed
      const detail = premieres.detail ?? movies.detail ?? null
      sources.push({
        id: 'tmdb',
        label: 'TMDb',
        state: failed ? 'error' : 'ready',
        detail: failed
          ? detail
          : `${premieres.events.length} premieres · ${movies.events.length} digital`
      })
    } else {
      sources.push({
        id: 'tmdb',
        label: 'TMDb',
        state: 'off',
        detail: 'Optional: add a key for premieres and movie digital dates.'
      })
    }

    const events = [
      ...mergeCalendarEvents(libraryEvents, external, series, today),
      ...movieEvents
    ]
    const month: CalendarMonth = { events, sources, savedAt: Date.now() }
    this.options.store.saveMonth(scope, key, month)
    return month
  }
}
