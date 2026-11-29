import type { CalendarEvent } from '@shared/calendar'
import type { Card } from '@shared/types'

/** The detail-page card for a calendar event, or null when nothing is in the library. */
export function eventCard(event: CalendarEvent): Card | null {
  if (!event.seriesId && !event.itemId) return null
  const series = event.unit === 'series' || !event.itemId
  const id = series ? event.seriesId : event.itemId
  if (!id) return null
  return {
    kind: series ? 'series' : 'episode',
    id,
    title: event.title,
    subtitle: event.subtitle,
    image: event.poster ?? event.image,
    shape: series ? 'poster' : 'landscape',
    seriesId: event.seriesId ?? null,
    watched: event.watched,
    progress: event.progress
  }
}
