/** The subset of mpv's `track-list` entries used for Jellyfin track mapping. */
export interface MpvTrack {
  id?: number
  type?: 'video' | 'audio' | 'sub' | string
  'ff-index'?: number
  title?: string
  external?: boolean
  'external-filename'?: string
  selected?: boolean
}

export type MpvTrackType = 'audio' | 'sub'

/**
 * Jellyfin's MediaStream.Index is the FFmpeg stream index, which mpv exposes
 * as `ff-index`. Track ids are mpv's own and must not be assumed to match.
 */
export function mpvIdForFfIndex(
  tracks: MpvTrack[],
  ffIndex: number,
  type?: MpvTrackType
): number | null {
  const track = tracks.find(
    (entry) =>
      entry['ff-index'] === ffIndex &&
      typeof entry.id === 'number' &&
      (!type || entry.type === type)
  )
  return track?.id ?? null
}

export function ffIndexForMpvId(
  tracks: MpvTrack[],
  mpvId: number,
  type?: MpvTrackType
): number | null {
  const track = tracks.find((entry) => entry.id === mpvId && (!type || entry.type === type))
  return typeof track?.['ff-index'] === 'number' && track['ff-index'] >= 0
    ? track['ff-index']
    : null
}
