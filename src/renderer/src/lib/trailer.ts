import type { CalendarEvent } from '@shared/calendar'
import type { ItemDetail, TrailerKind, TrailerQuery } from '@shared/types'

/** The release's own ids, with an episode falling back to its series. */
export function trailerQueryForEvent(event: CalendarEvent): TrailerQuery {
  return {
    title: event.title,
    kind: event.unit,
    tmdbId: event.ids?.tmdb ?? null,
    itemId: event.itemId ?? null,
    seriesId: event.seriesId ?? null
  }
}

/**
 * A detail-page query. Only movies, series and episodes have trailers; a
 * season or collection returns null so the page never asks for one.
 */
export function trailerQueryForDetail(data: ItemDetail): TrailerQuery | null {
  if (data.kind !== 'movie' && data.kind !== 'series' && data.kind !== 'episode') return null
  const kind: TrailerKind = data.kind
  return {
    title: data.title,
    kind,
    tmdbId: data.providerIds['Tmdb'] ?? data.providerIds['tmdb'] ?? null,
    itemId: data.kind === 'series' ? null : data.id,
    seriesId: data.kind === 'series' ? data.id : (data.series?.id ?? null)
  }
}
