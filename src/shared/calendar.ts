/** Types for the release calendar. Shared by main, preload and the renderer. */

/**
 * `all` shows every release, grouped to one card per title per day.
 * `premieres` shows only series premieres (S01E01); `seasons` S02+E01.
 * `movies` shows the US digital release dates of films.
 */
export type CalendarView = 'all' | 'premieres' | 'seasons' | 'movies'

/**
 * `available` means a playable file is in the library. `missing` means the
 * episode aired and the server knows about it as a virtual item. `upcoming`
 * means it has not aired yet. `outside` is a title known to an external source
 * but not present in the library at all.
 */
export type CalendarStatus = 'available' | 'missing' | 'upcoming' | 'outside'

export type CalendarSourceName = 'library' | 'tvmaze' | 'tmdb'

export type CalendarWeekStart = 'monday' | 'sunday'

/** External ids used to match the same show across sources. */
export interface CalendarIds {
  tmdb?: string
  tvdb?: string
  imdb?: string
  tvmaze?: string
}

export interface CalendarEvent {
  /** Stable within a render: `<show key>:<day>`. */
  id: string
  /** Stable key used by the local "hide this show" list. */
  showId?: string
  /** External ids, when a source knows them. */
  ids?: CalendarIds
  /** The viewer marked this show as one they want to follow outside the library. */
  interested?: boolean
  /** An episode, a series card, or a film's digital release. */
  unit: 'episode' | 'series' | 'movie'
  title: string
  /** "S2E04", "2 episodes", "New series" or "New season 2". */
  subtitle?: string
  seriesId?: string
  itemId?: string
  image: string | null
  poster: string | null
  /** YYYY-MM-DD. Date-only by design: see docs/calendar.md. */
  day: string
  status: CalendarStatus
  sources: CalendarSourceName[]
  /**
   * Source popularity: TMDb popularity or TVmaze weight. Higher is more
   * important when several releases share a day.
   */
  importance?: number
  /** The network a premiere belongs to, when a source knows it. */
  service?: { id: string; name: string } | null
  season?: number | null
  episode?: number | null
  /** How many episodes of this show are on this day. */
  episodeCount?: number | null
  isPremiere?: boolean
  isFinale?: boolean
  watched?: boolean
  progress?: number
  note?: string | null
}

export interface CalendarDay {
  day: string
  events: CalendarEvent[]
}

export interface CalendarFeed {
  from: string
  to: string
  view: CalendarView
  days: CalendarDay[]
  sources: SourceStatus[]
  generatedAt: string
  /** The feed came from cache and the refresh failed or is still running. */
  stale: boolean
}

export interface CalendarDigestDay {
  day: string
  /** Distinct shows on this day, not episodes. */
  count: number
  /** Up to two poster URLs for the mosaic. */
  images: (string | null)[]
  /** How many shows on this day are marked "Add to Upcoming". */
  following?: number
  /** Parallel to `images`: this specific poster is a followed show. */
  followed?: boolean[]
}

export interface CalendarDigest {
  days: CalendarDigestDay[]
  /**
   * The first day a later batch should ask for. Home's Upcoming strip reads a
   * window at a time, so the cursor continues past the last day it rendered.
   */
  next: string
}

export type SourceState = 'ready' | 'off' | 'error'

export interface SourceStatus {
  id: CalendarSourceName
  label: string
  state: SourceState
  /** Short line for Settings: "API key missing", "last refresh failed". */
  detail: string | null
}

/** One show hidden from the calendar, with a title for the restore list. */
export interface CalendarHiddenEntry {
  id: string
  title: string
}

/** A show outside the library the viewer wants on the Home shelf. */
export interface CalendarInterest {
  id: string
  title: string
  ids?: CalendarIds
}

export const MAX_CALENDAR_HIDDEN = 500
export const MAX_CALENDAR_INTERESTS = 500

/**
 * Normalizers for the account lists. They are shared by the on-disk stores and
 * the backup importer so an old exported list keeps exactly the shape a local
 * store would have written.
 */
export function normalizeCalendarHiddenEntries(value: unknown): CalendarHiddenEntry[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const entries: CalendarHiddenEntry[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { id, title } = item as Partial<CalendarHiddenEntry>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    entries.push({
      id,
      title: typeof title === 'string' && title.trim() ? title.trim() : 'TV series'
    })
  }
  return entries.slice(0, MAX_CALENDAR_HIDDEN)
}

export function normalizeCalendarInterests(value: unknown): CalendarInterest[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const entries: CalendarInterest[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { id, title, ids } = item as Partial<CalendarInterest>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    const cleanIds: CalendarInterest['ids'] = {}
    if (ids && typeof ids === 'object') {
      for (const key of ['tmdb', 'tvdb', 'imdb', 'tvmaze'] as const) {
        const value = ids[key]
        if (typeof value === 'string' && value) cleanIds[key] = value
      }
    }
    entries.push({
      id,
      title: typeof title === 'string' && title.trim() ? title.trim() : 'TV series',
      ...(Object.keys(cleanIds).length ? { ids: cleanIds } : {})
    })
  }
  return entries.slice(0, MAX_CALENDAR_INTERESTS)
}

export interface CalendarSettings {
  enabled: boolean
  /** `all`, series premieres, new seasons, or movie digital releases. */
  view: CalendarView
  weekStart: CalendarWeekStart
  /** Network names to hide; empty means every network is shown. */
  hiddenNetworks: string[]
  /** Visible statuses; empty means every status. */
  statuses: CalendarStatus[]
  /** TVmaze premieres need no key; kept switchable for troubleshooting. */
  tvmaze: boolean
  /**
   * Whether the Home Upcoming shelf includes titles outside the library.
   * Off by default: Home shows your shows unless asked otherwise.
   */
  homePremieres: boolean
}

/** One network seen in the calendar data, with how many releases carry it. */
export interface CalendarNetwork {
  name: string
  count: number
}

/**
 * The TMDb networks used to fetch premieres. TMDb can only filter discover by
 * numeric network id, so these stay a fixed request set; the viewer-facing
 * network filter uses names across every source instead.
 */
export const TMDB_PREMIERE_NETWORKS: { id: string; name: string }[] = [
  { id: '213', name: 'Netflix' },
  { id: '2739', name: 'Disney+' },
  { id: '453', name: 'Hulu' },
  { id: '1024', name: 'Prime Video' },
  { id: '2552', name: 'Apple TV+' },
  { id: '49', name: 'HBO' }
]

export const CALENDAR_STATUS_LABELS: Record<CalendarStatus, string> = {
  available: 'In library',
  missing: 'Missing',
  upcoming: 'Coming up',
  outside: 'Not in library'
}

export const CALENDAR_STATUSES: CalendarStatus[] = ['available', 'missing', 'upcoming', 'outside']

export function defaultCalendarSettings(): CalendarSettings {
  return {
    enabled: true,
    view: 'all',
    weekStart: 'monday',
    hiddenNetworks: [],
    statuses: [],
    tvmaze: true,
    homePremieres: false
  }
}

function isStatus(value: unknown): value is CalendarStatus {
  return CALENDAR_STATUSES.includes(value as CalendarStatus)
}

/**
 * Map a stored view to a known view, preferring the current `view` field over
 * the legacy `unit` field (`episode` meant all, `series` meant premieres).
 */
function normalizeView(
  value: unknown,
  legacyUnit: unknown,
  fallback: CalendarView
): CalendarView {
  switch (value) {
    case 'all':
    case 'premieres':
    case 'seasons':
    case 'movies':
      return value
    default:
      break
  }
  switch (legacyUnit) {
    case 'episode':
      return 'all'
    case 'series':
      return 'premieres'
    default:
      return fallback
  }
}

/** Keep known values, drop malformed ones, preserve a deliberate empty list. */
export function normalizeCalendarSettings(value: unknown): CalendarSettings {
  const defaults = defaultCalendarSettings()
  if (!value || typeof value !== 'object') return defaults
  const raw = value as Partial<CalendarSettings> & { unit?: unknown }
  const hiddenNetworks: string[] = []
  const seenNetworks = new Set<string>()
  if (Array.isArray(raw.hiddenNetworks)) {
    for (const value of raw.hiddenNetworks) {
      if (typeof value !== 'string') continue
      const name = value.trim()
      if (!name) continue
      const key = name.toLowerCase()
      if (seenNetworks.has(key)) continue
      seenNetworks.add(key)
      hiddenNetworks.push(name)
    }
  }
  const statuses = Array.isArray(raw.statuses)
    ? [...new Set(raw.statuses.filter(isStatus))]
    : []
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    view: normalizeView(raw.view, raw.unit, defaults.view),
    weekStart: raw.weekStart === 'sunday' ? 'sunday' : 'monday',
    hiddenNetworks,
    statuses,
    tvmaze: typeof raw.tvmaze === 'boolean' ? raw.tvmaze : defaults.tvmaze,
    homePremieres:
      typeof raw.homePremieres === 'boolean' ? raw.homePremieres : defaults.homePremieres
  }
}

/** The statuses a feed should show. An empty list means all of them. */
export function visibleStatuses(settings: CalendarSettings): Set<CalendarStatus> {
  return new Set(settings.statuses.length ? settings.statuses : CALENDAR_STATUSES)
}

const STATUS_IMPORTANCE: Record<CalendarStatus, number> = {
  available: 3,
  missing: 2,
  upcoming: 1,
  outside: 0
}

/**
 * Order releases within one day by importance: followed titles, then the
 * viewer's library, then source popularity (TMDb popularity or TVmaze weight),
 * then status, then title. Month cells and the selected-day panel use the same
 * order, so the most important release gets the large mosaic tile and the first
 * card.
 */
export function compareCalendarEvents(a: CalendarEvent, b: CalendarEvent): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1
  const followed = Number(Boolean(b.interested)) - Number(Boolean(a.interested))
  if (followed) return followed
  const library =
    Number(b.sources.includes('library')) - Number(a.sources.includes('library'))
  if (library) return library
  const importance = (b.importance ?? 0) - (a.importance ?? 0)
  if (importance) return importance
  const status = STATUS_IMPORTANCE[b.status] - STATUS_IMPORTANCE[a.status]
  if (status) return status
  return a.title.localeCompare(b.title)
}
