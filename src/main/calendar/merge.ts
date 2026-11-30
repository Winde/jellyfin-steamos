import type { CalendarEvent, CalendarIds } from '@shared/calendar'
import { seriesKey } from './group'

export interface SeriesRef extends CalendarIds {
  id: string
  name?: string
}

function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(\d{4}\)$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function conflicts(a?: CalendarIds, b?: CalendarIds): boolean {
  return Boolean(
    (a?.tmdb && b?.tmdb && a.tmdb !== b.tmdb) ||
      (a?.tvdb && b?.tvdb && a.tvdb !== b.tvdb) ||
      (a?.imdb && b?.imdb && a.imdb !== b.imdb)
  )
}

function identity(event: CalendarEvent): string {
  const season = event.season ?? null
  const episode = event.episode ?? null
  if (season === null && episode === null) return `${seriesKey(event)}|premiere`
  return `${seriesKey(event)}|${season}|${episode}`
}

function mergeSame(a: CalendarEvent, b: CalendarEvent): CalendarEvent {
  const library = a.sources.includes('library') ? a : b.sources.includes('library') ? b : null
  const tvmaze = a.sources.includes('tvmaze') ? a : b.sources.includes('tvmaze') ? b : null
  const primary = library ?? tvmaze ?? a
  const secondary = primary === a ? b : a
  const ids: CalendarIds = { ...secondary.ids, ...primary.ids }
  const status = a.status === 'available' || b.status === 'available' ? 'available' : primary.status
  // Dates: the library is authoritative, then TVmaze; TMDb only fills a gap.
  const day = library?.day ?? tvmaze?.day ?? primary.day
  return {
    ...secondary,
    ...primary,
    id: primary.id,
    ids,
    day,
    episodeCount: Math.max(primary.episodeCount ?? 1, secondary.episodeCount ?? 1),
    isPremiere: Boolean(primary.isPremiere || secondary.isPremiere),
    isFinale: Boolean(primary.isFinale || secondary.isFinale),
    sources: [...new Set([...a.sources, ...b.sources])],
    service: primary.service ?? secondary.service ?? null,
    poster: primary.poster ?? secondary.poster,
    image: primary.image ?? secondary.image,
    note: primary.note ?? secondary.note ?? null,
    status,
    importance: Math.max(primary.importance ?? 0, secondary.importance ?? 0)
  }
}

/**
 * Merge the library with external premieres. Identity is the show cluster plus
 * season/episode, so the same premiere from three sources is one event. The
 * library wins the fields it owns (status, date, art, progress); external
 * sources only fill gaps. No source can produce a second card for the same
 * episode.
 */
export function mergeCalendarEvents(
  libraryEvents: readonly CalendarEvent[],
  externalEvents: readonly CalendarEvent[],
  series: readonly SeriesRef[],
  today: string
): CalendarEvent[] {
  const bySeriesId = new Map(series.map((show) => [show.id, show]))
  const byTmdb = new Map<string, SeriesRef>()
  const byTvdb = new Map<string, SeriesRef>()
  const byImdb = new Map<string, SeriesRef>()
  const byTitle = new Map<string, SeriesRef | null>()
  for (const show of series) {
    if (show.tmdb) byTmdb.set(show.tmdb, show)
    if (show.tvdb) byTvdb.set(show.tvdb, show)
    if (show.imdb) byImdb.set(show.imdb, show)
    if (show.name) {
      const key = normalizeTitle(show.name)
      byTitle.set(key, byTitle.has(key) ? null : show)
    }
  }

  const library = libraryEvents.map((event) => {
    if (!event.seriesId) return event
    const show = bySeriesId.get(event.seriesId)
    if (!show) return event
    return { ...event, ids: event.ids ?? { tmdb: show.tmdb, tvdb: show.tvdb, imdb: show.imdb } }
  })

  // A source season start is stale when the library already has an earlier
  // episode of that season. Jellyfin can number the specials differently, so
  // the source's E1 is a duplicate of a library episode, not a new season.
  const librarySeasonDays = new Map<string, string>()
  for (const event of libraryEvents) {
    const season = event.season ?? 0
    if (!event.seriesId || season <= 1) continue
    const key = `${event.seriesId}|${season}`
    const known = librarySeasonDays.get(key)
    if (!known || event.day < known) librarySeasonDays.set(key, event.day)
  }

  const boundExternal = externalEvents.map((event) => {
    const match =
      (event.ids?.tmdb ? byTmdb.get(event.ids.tmdb) : undefined) ??
      (event.ids?.tvdb ? byTvdb.get(event.ids.tvdb) : undefined) ??
      (event.ids?.imdb ? byImdb.get(event.ids.imdb) : undefined) ??
      byTitle.get(normalizeTitle(event.title))
    if (!match) {
      return {
        ...event,
        status: event.day > today ? ('upcoming' as const) : ('outside' as const)
      }
    }
    return {
      ...event,
      seriesId: match.id,
      showId: match.id,
      ids: { ...event.ids, ...match },
      status: event.day > today ? ('upcoming' as const) : ('missing' as const),
      sources: [...new Set([...event.sources, 'library' as const])],
      note:
        event.day > today
          ? 'Series in your library'
          : 'No episode for this premiere in the library'
    }
  })

  const external = boundExternal.filter((event) => {
    if (event.itemId) return true
    const season = event.season ?? 0
    if (season <= 1 || event.episode !== 1 || !event.seriesId) return true
    const libraryDay = librarySeasonDays.get(`${event.seriesId}|${season}`)
    return !libraryDay || libraryDay >= event.day
  })

  const byIdentity = new Map<string, CalendarEvent>()
  for (const event of [...library, ...external]) {
    const key = identity(event)
    const existing = byIdentity.get(key)
    byIdentity.set(key, existing ? mergeSame(existing, event) : event)
  }

  // TVmaze frequently has no TMDb id while TMDb only has its own numeric id.
  // Two external premieres with the same title are the same show unless both
  // sides carry conflicting ids, so merge them instead of showing two cards.
  const merged = [...byIdentity.values()]
  const final: CalendarEvent[] = []
  const premiereIndex = new Map<string, number>()
  for (const event of merged) {
    if (!event.isPremiere || event.sources.includes('library')) {
      final.push(event)
      continue
    }
    const key = normalizeTitle(event.title)
    const at = premiereIndex.get(key)
    if (at === undefined) {
      premiereIndex.set(key, final.length)
      final.push(event)
      continue
    }
    const existing = final[at]
    if (conflicts(existing.ids, event.ids)) {
      final.push(event)
      continue
    }
    final[at] = mergeSame(existing, event)
  }

  return final.sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? -1 : 1
    return (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0)
  })
}
