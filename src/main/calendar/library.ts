import type { CalendarEvent, CalendarIds } from '@shared/calendar'
import { sourceDay } from '@shared/day'
import { episodeLabel, posterUrl, progressOf, thumbUrl } from '../jellyfin/map'
import type { BaseItem } from '../jellyfin/types'

/** External ids for a Jellyfin series, used to match premiere sources. */
export type SeriesIds = CalendarIds

/** Episodes from the library that fall inside the feed window. */
export function toLibraryEvents(
  serverUrl: string,
  items: readonly BaseItem[],
  today: string,
  idsBySeries?: ReadonlyMap<string, SeriesIds>
): CalendarEvent[] {
  const events: CalendarEvent[] = []
  for (const item of items) {
    const day = sourceDay(item.PremiereDate)
    if (!day || !item.Id) continue
    const available = item.LocationType !== 'Virtual'
    const status = available ? 'available' : day > today ? 'upcoming' : 'missing'
    const label = episodeLabel(item)
    const ids = item.SeriesId ? idsBySeries?.get(item.SeriesId) : undefined
    events.push({
      id: `jellyfin:${item.Id}`,
      showId: item.SeriesId ?? item.Id,
      ids,
      unit: 'episode',
      title: item.SeriesName ?? item.Name ?? 'Untitled',
      subtitle: label ?? undefined,
      seriesId: item.SeriesId ?? undefined,
      itemId: item.Id,
      image: thumbUrl(serverUrl, item, 640),
      poster: posterUrl(serverUrl, item, 440),
      day,
      status,
      sources: ['library'],
      service: null,
      season: item.ParentIndexNumber ?? null,
      episode: item.IndexNumber ?? null,
      watched: Boolean(item.UserData?.Played),
      progress: progressOf(item),
      note: available ? null : day > today ? 'Not aired yet' : 'No file in the library'
    })
  }
  return events
}
