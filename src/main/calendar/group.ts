import type { CalendarEvent, CalendarStatus, CalendarView } from '@shared/calendar'
import { compareCalendarEvents } from '@shared/calendar'

const STATUS_RANK: Record<CalendarStatus, number> = {
  available: 3,
  missing: 2,
  upcoming: 1,
  outside: 0
}

/** The identity a show's or film's cards belong to. */
export function seriesKey(event: CalendarEvent): string {
  if (event.unit === 'movie') {
    if (event.showId) return event.showId
    if (event.ids?.tmdb) return `movie:tmdb:${event.ids.tmdb}`
    return `movie:title:${event.title.trim().toLowerCase()}`
  }
  if (event.seriesId) return `library:${event.seriesId}`
  if (event.ids?.tmdb) return `tmdb:${event.ids.tmdb}`
  if (event.ids?.tvdb) return `tvdb:${event.ids.tvdb}`
  if (event.ids?.imdb) return `imdb:${event.ids.imdb}`
  const tmdb = /^tmdb:(\d+)/.exec(event.id)
  if (tmdb) return `tmdb:${tmdb[1]}`
  return `title:${event.title.trim().toLowerCase()}`
}

function betterStatus(a: CalendarStatus, b: CalendarStatus): CalendarStatus {
  return STATUS_RANK[a] >= STATUS_RANK[b] ? a : b
}

function isPremiere(event: CalendarEvent): boolean {
  return Boolean(event.isPremiere || (event.season === 1 && event.episode === 1))
}

/**
 * The first library episode known for each later season. A source's "season
 * start" is only real when the library has nothing earlier: Jellyfin may number
 * a season's specials differently (for example E3/E4 before the source's E1),
 * and the source's E1 is then a duplicate, not a premiere.
 */
function librarySeasonFirstDays(events: readonly CalendarEvent[]): Map<string, string> {
  const days = new Map<string, string>()
  for (const event of events) {
    if (!event.itemId) continue
    const season = event.season ?? 0
    if (season <= 1) continue
    const key = `${seriesKey(event)}|s${season}`
    const known = days.get(key)
    if (!known || event.day < known) days.set(key, event.day)
  }
  return days
}

/**
 * A source's season start is stale when the library already has an earlier
 * episode of that season: Jellyfin may number the season's specials differently,
 * so the source's E1 is a duplicate of a library episode, not a new season.
 */
function isStaleSeasonStart(
  event: CalendarEvent,
  libraryDays: ReadonlyMap<string, string>
): boolean {
  if (event.itemId) return false
  const season = event.season ?? 0
  if (season <= 1 || event.episode !== 1) return false
  const libraryDay = libraryDays.get(`${seriesKey(event)}|s${season}`)
  return Boolean(libraryDay && libraryDay < event.day)
}

function mergeGroup(list: CalendarEvent[], view: CalendarView): CalendarEvent {
  const sorted = [...list].sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? -1 : 1
    return (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)
  })
  const first = sorted[0]
  const status = sorted.reduce<CalendarStatus>(
    (current, event) => betterStatus(current, event.status),
    'outside'
  )
  const sources = [...new Set(sorted.flatMap((event) => event.sources))]
  const premiere = sorted.find(isPremiere)
  const seasonStart = sorted.find((event) => event.episode === 1 && (event.season ?? 0) > 1)
  const seen = new Set<string>()
  const episodes = sorted.filter((event) => {
    if (!event.episode) return false
    const key = `${event.season ?? 0}:${event.episode}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const count = Math.max(episodes.length, 1)

  return {
    id: `show:${seriesKey(first)}:${first.day}`,
    showId: first.showId,
    ids: first.ids,
    unit:
      first.unit === 'movie'
        ? 'movie'
        : premiere || count > 1
          ? 'series'
          : 'episode',
    title: first.title,
    subtitle:
      first.unit === 'movie'
        ? first.subtitle
        : view === 'premieres'
          ? 'New series'
          : count > 1
            ? `${count} episodes`
            : seasonStart
              ? `New season ${seasonStart.season}`
              : first.subtitle,
    seriesId: first.seriesId,
    itemId: first.itemId,
    image: first.image,
    poster: first.poster,
    day: first.day,
    status,
    sources,
    importance: Math.max(0, ...sorted.map((event) => event.importance ?? 0)),
    service: sorted.find((event) => event.service)?.service ?? null,
    season: premiere?.season ?? seasonStart?.season ?? first.season ?? null,
    episode: earliestEpisode(sorted),
    episodeCount: count,
    isPremiere: Boolean(premiere),
    interested: sorted.some((event) => event.interested),
    isFinale: sorted.some((event) => event.isFinale),
    watched: sorted.every((event) => event.watched),
    progress: Math.max(0, ...sorted.map((event) => event.progress ?? 0)),
    note:
      status === 'available' && count > 1
        ? `${episodes.length} of ${count} episodes in library`
        : first.note ?? null
  }
}

function earliestEpisode(events: CalendarEvent[]): number | null {
  const numbers = events
    .map((event) => event.episode)
    .filter((value): value is number => typeof value === 'number')
  return numbers.length ? Math.min(...numbers) : null
}

/**
 * One card per title per day. Two episodes of the same show on Tuesday are a
 * single Tuesday card, not two; a film is one card on its digital date.
 * `premieres` keeps only S01E01 and collapses a show to its first premiere so a
 * duplicate source cannot produce two cards.
 */
export function groupByShowPerDay(
  events: readonly CalendarEvent[],
  view: CalendarView
): CalendarEvent[] {
  const libraryDays = librarySeasonFirstDays(events)
  const filtered = events.filter((event) => {
    if (isStaleSeasonStart(event, libraryDays)) return false
    if (view === 'movies') return event.unit === 'movie'
    if (event.unit === 'movie') return view === 'all'
    if ((event.season ?? 0) === 0) return false
    if (view === 'premieres') return isPremiere(event)
    if (view === 'seasons') return (event.season ?? 0) > 1 && event.episode === 1
    return true
  })
  const groups = new Map<string, CalendarEvent[]>()
  for (const event of filtered) {
    const key =
      view === 'premieres'
        ? seriesKey(event)
        : view === 'seasons'
          ? `${seriesKey(event)}|s${event.season ?? 0}`
          : `${seriesKey(event)}|${event.day}`
    const list = groups.get(key)
    if (list) list.push(event)
    else groups.set(key, [event])
  }

  return [...groups.values()]
    .map((list) => mergeGroup(list, view))
    .sort(compareCalendarEvents)
}
