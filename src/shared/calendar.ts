/** Types for the release calendar. Shared by main, preload and the renderer. */

/**
 * `all` shows every release, grouped to one card per show per day.
 * `premieres` shows only series premieres (S01E01).
 */
export type CalendarView = 'all' | 'premieres' | 'seasons'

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
  unit: 'episode' | 'series'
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

export interface CalendarSettings {
  enabled: boolean
  /** `all` or series premieres only. */
  view: CalendarView
  weekStart: CalendarWeekStart
  /** Network names to show; empty means every network. */
  networks: string[]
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

/** Settings written before networks were name-based stored TMDb ids. */
const LEGACY_NETWORK_NAMES: Record<string, string> = Object.fromEntries(
  TMDB_PREMIERE_NETWORKS.map((network) => [network.id, network.name])
)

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
    networks: [],
    statuses: [],
    tvmaze: true,
    homePremieres: false
  }
}

function isStatus(value: unknown): value is CalendarStatus {
  return CALENDAR_STATUSES.includes(value as CalendarStatus)
}

/** Keep known values, drop malformed ones, preserve a deliberate empty list. */
export function normalizeCalendarSettings(value: unknown): CalendarSettings {
  const defaults = defaultCalendarSettings()
  if (!value || typeof value !== 'object') return defaults
  const raw = value as Partial<CalendarSettings> & { unit?: unknown }
  const networks: string[] = []
  const seenNetworks = new Set<string>()
  if (Array.isArray(raw.networks)) {
    for (const value of raw.networks) {
      if (typeof value !== 'string') continue
      const name = LEGACY_NETWORK_NAMES[value] ?? value.trim()
      if (!name) continue
      const key = name.toLowerCase()
      if (seenNetworks.has(key)) continue
      seenNetworks.add(key)
      networks.push(name)
    }
  }
  const statuses = Array.isArray(raw.statuses)
    ? [...new Set(raw.statuses.filter(isStatus))]
    : []
  // `unit` was the old name: episode = all, series = premieres.
  const view: CalendarView =
    raw.view === 'premieres' || raw.unit === 'series'
      ? 'premieres'
      : raw.view === 'seasons'
        ? 'seasons'
        : raw.view === 'all' || raw.unit === 'episode'
          ? 'all'
          : defaults.view
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    view,
    weekStart: raw.weekStart === 'sunday' ? 'sunday' : 'monday',
    networks,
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
