import { describe, expect, it } from 'vitest'
import { ffIndexForMpvId, mpvIdForFfIndex, type MpvTrack } from './tracks'

const tracks: MpvTrack[] = [
  { id: 1, type: 'video', 'ff-index': 0 },
  { id: 2, type: 'audio', 'ff-index': 1 },
  { id: 3, type: 'audio', 'ff-index': 2 },
  { id: 4, type: 'sub', 'ff-index': 3 },
  { id: 5, type: 'sub', external: true, 'external-filename': 'subtitle.srt' }
]

describe('Jellyfin stream index to mpv track id', () => {
  it('maps FFmpeg stream indexes, not list positions', () => {
    expect(mpvIdForFfIndex(tracks, 2, 'audio')).toBe(3)
    expect(mpvIdForFfIndex(tracks, 3, 'sub')).toBe(4)
  })

  it('skips the wrong type and unknown indexes', () => {
    expect(mpvIdForFfIndex(tracks, 1, 'sub')).toBeNull()
    expect(mpvIdForFfIndex(tracks, 99)).toBeNull()
  })

  it('maps back for progress reporting and ignores external tracks', () => {
    expect(ffIndexForMpvId(tracks, 3, 'audio')).toBe(2)
    expect(ffIndexForMpvId(tracks, 4, 'sub')).toBe(3)
    expect(ffIndexForMpvId(tracks, 5, 'sub')).toBeNull()
  })
})
