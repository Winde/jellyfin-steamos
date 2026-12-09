import type { CalendarEvent } from '@shared/calendar'
import type { ItemDetail, TrailerKind, TrailerQuery } from '@shared/types'

/**
 * The embedded player URL. YouTube requires both a Referer and a matching
 * `origin` for embeds; the packaged renderer is served over loopback HTTP so
 * `window.location.origin` is a real http origin. A file:// origin is omitted.
 */
export function youtubeEmbedUrl(youtubeId: string, origin: string): string {
  const params = new URLSearchParams({
    autoplay: '1',
    rel: '0',
    modestbranding: '1'
  })
  if (/^https?:\/\//i.test(origin)) params.set('origin', origin)
  return `https://www.youtube-nocookie.com/embed/${youtubeId}?${params.toString()}`
}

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
