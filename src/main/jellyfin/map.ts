import type { Card, CardKind, CardShape } from '@shared/types'
import type { BaseItem } from './types'

function quality(width: number): string {
  return `&maxWidth=${width}&quality=90`
}

export function primaryUrl(serverUrl: string, item: BaseItem, width = 440): string | null {
  const tag = item.ImageTags?.Primary
  if (!item.Id || !tag) return null
  return `${serverUrl}/Items/${encodeURIComponent(item.Id)}/Images/Primary?tag=${encodeURIComponent(tag)}${quality(width)}`
}

/**
 * A poster-shaped episode should use the series poster when Jellyfin provides
 * one, otherwise an episode still in a portrait frame looks wrong.
 */
export function posterUrl(serverUrl: string, item: BaseItem, width = 440): string | null {
  if (item.Type === 'Episode') {
    const seriesId = item.SeriesId ?? item.ParentPrimaryImageItemId
    const seriesTag = item.SeriesPrimaryImageTag ?? item.ParentPrimaryImageTag
    if (seriesId && seriesTag) {
      return `${serverUrl}/Items/${encodeURIComponent(seriesId)}/Images/Primary?tag=${encodeURIComponent(seriesTag)}${quality(width)}`
    }
  }
  return primaryUrl(serverUrl, item, width)
}

export function backdropUrl(serverUrl: string, item: BaseItem, width = 1920): string | null {
  const tag = item.BackdropImageTags?.[0]
  if (item.Id && tag) {
    return `${serverUrl}/Items/${encodeURIComponent(item.Id)}/Images/Backdrop/0?tag=${encodeURIComponent(tag)}${quality(width)}`
  }
  const parentId = item.ParentBackdropItemId
  const parentTag = item.ParentBackdropImageTags?.[0]
  if (parentId && parentTag) {
    return `${serverUrl}/Items/${encodeURIComponent(parentId)}/Images/Backdrop/0?tag=${encodeURIComponent(parentTag)}${quality(width)}`
  }
  return primaryUrl(serverUrl, item, width)
}

export function thumbUrl(serverUrl: string, item: BaseItem, width = 640): string | null {
  const thumb = item.ImageTags?.Thumb
  if (item.Id && thumb) {
    return `${serverUrl}/Items/${encodeURIComponent(item.Id)}/Images/Thumb?tag=${encodeURIComponent(thumb)}${quality(width)}`
  }
  // Episodes usually have a unique Primary still but no Thumb. Prefer it before
  // the series-level parent thumb, otherwise every episode shows the same image.
  if (item.Type === 'Episode' && item.Id && item.ImageTags?.Primary) {
    return primaryUrl(serverUrl, item, width)
  }
  if (item.ParentThumbItemId && item.ParentThumbImageTag) {
    return `${serverUrl}/Items/${encodeURIComponent(item.ParentThumbItemId)}/Images/Thumb?tag=${encodeURIComponent(item.ParentThumbImageTag)}${quality(width)}`
  }
  return backdropUrl(serverUrl, item, width) ?? primaryUrl(serverUrl, item, width)
}

export function personUrl(serverUrl: string, item: BaseItem, width = 200): string | null {
  const tag = item.ImageTags?.Primary
  if (!item.Id || !tag) return null
  return `${serverUrl}/Items/${encodeURIComponent(item.Id)}/Images/Primary?tag=${encodeURIComponent(tag)}${quality(width)}`
}

export function minutesOf(item: BaseItem): number | null {
  if (!item.RunTimeTicks) return null
  const minutes = Math.round(item.RunTimeTicks / 600_000_000)
  return minutes > 0 ? minutes : null
}

export function progressOf(item: BaseItem): number {
  const user = item.UserData
  if (!user) return 0
  if (user.PlayedPercentage && user.PlayedPercentage > 0) {
    return Math.min(1, user.PlayedPercentage / 100)
  }
  if (user.PlaybackPositionTicks && item.RunTimeTicks) {
    return Math.min(1, user.PlaybackPositionTicks / item.RunTimeTicks)
  }
  return 0
}

export function kindOf(item: BaseItem): CardKind {
  switch (item.Type) {
    case 'Movie':
      return 'movie'
    case 'Series':
      return 'series'
    case 'Episode':
      return 'episode'
    case 'Season':
      return 'season'
    case 'BoxSet':
      return 'collection'
    case 'Person':
      return 'person'
    case 'CollectionFolder':
    case 'UserView':
      return 'library'
    default:
      return 'movie'
  }
}

export function shapeOf(kind: CardKind): CardShape {
  if (kind === 'episode') return 'landscape'
  if (kind === 'library') return 'wide'
  if (kind === 'person') return 'square'
  return 'poster'
}

export function episodeLabel(item: BaseItem): string | null {
  const season = item.ParentIndexNumber
  const episode = item.IndexNumber
  if (season == null && episode == null) return null
  if (season != null && episode != null) {
    return `S${season}E${String(episode).padStart(2, '0')}`
  }
  if (episode != null) return `E${String(episode).padStart(2, '0')}`
  return `S${season}`
}

/**
 * Upcoming means both "not in the library" and "not aired yet". The server's
 * Upcoming endpoint also returns files it already has, including ones that
 * aired yesterday, so filter on the item itself.
 */
export function isUpcomingEpisode(item: BaseItem): boolean {
  if (item.LocationType !== 'Virtual' || !item.PremiereDate) return false
  const time = new Date(item.PremiereDate).getTime()
  return Number.isFinite(time) && time > Date.now()
}

export function toCard(serverUrl: string, item: BaseItem, shape?: CardShape): Card {
  const kind = kindOf(item)
  const resolvedShape = shape ?? shapeOf(kind)
  const isLandscape = resolvedShape === 'landscape'
  const image = isLandscape ? thumbUrl(serverUrl, item, 640) : posterUrl(serverUrl, item, 440)
  const image2x = isLandscape
    ? backdropUrl(serverUrl, item, 1920)
    : backdropUrl(serverUrl, item, 1280)

  const subtitleParts: string[] = []
  if (item.Type === 'Episode') {
    if (item.SeriesName) subtitleParts.push(item.SeriesName)
    const label = episodeLabel(item)
    if (label) subtitleParts.push(label)
  } else if (item.Type === 'Season' && item.SeriesName) {
    subtitleParts.push(item.SeriesName)
  } else if (item.ProductionYear) {
    subtitleParts.push(String(item.ProductionYear))
  }
  if (item.Type === 'BoxSet') subtitleParts.push('Collection')

  return {
    kind,
    id: item.Id ?? '',
    title: item.Name ?? 'Untitled',
    subtitle: subtitleParts.join(' · ') || undefined,
    image,
    image2x,
    shape: resolvedShape,
    year: item.ProductionYear ?? null,
    minutes: minutesOf(item),
    progress: progressOf(item),
    watched: Boolean(item.UserData?.Played),
    unplayedCount: item.UserData?.UnplayedItemCount ?? null,
    rating: item.OfficialRating ?? null,
    seriesId: item.SeriesId ?? null,
    premiereDate: item.PremiereDate ?? null,
    available: item.LocationType !== 'Virtual'
  }
}

export function toPersonCard(serverUrl: string, person: BaseItem, role?: string): Card {
  return {
    kind: 'person',
    id: person.Id ?? '',
    title: person.Name ?? 'Unknown',
    subtitle: role,
    image: personUrl(serverUrl, person, 220),
    image2x: personUrl(serverUrl, person, 440),
    shape: 'square'
  }
}
