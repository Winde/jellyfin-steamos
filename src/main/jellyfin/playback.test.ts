import { describe, expect, it } from 'vitest'
import { playMethodFor } from './playback'

describe('play method classification', () => {
  it('is DirectPlay when there is no transcoding URL', () => {
    expect(playMethodFor({ hasTranscodingUrl: false })).toBe('DirectPlay')
  })

  it('is DirectStream when only the container or audio changes', () => {
    expect(
      playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: 'h264',
        targetVideoCodec: 'h264',
        sourceAudioCodec: 'eac3',
        targetAudioCodec: 'aac',
        transcodeReasons: 'ContainerNotSupported,AudioCodecNotSupported'
      })
    ).toBe('DirectStream')
  })

  it('is DirectStream when the video codec is copied (HEVC fMP4 remux)', () => {
    expect(
      playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: 'hevc',
        targetVideoCodec: 'hevc',
        sourceAudioCodec: 'eac3',
        targetAudioCodec: 'aac',
        transcodeReasons: 'ContainerNotSupported,AudioCodecNotSupported'
      })
    ).toBe('DirectStream')
  })

  it('is Transcode when the video codec or range changes', () => {
    expect(
      playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: 'hevc',
        targetVideoCodec: 'h264',
        transcodeReasons: 'VideoCodecNotSupported'
      })
    ).toBe('Transcode')
    expect(
      playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: 'hevc',
        targetVideoCodec: 'hevc',
        transcodeReasons: 'VideoRangeTypeNotSupported'
      })
    ).toBe('Transcode')
  })

  it('is Transcode when subtitles must be burned in', () => {
    expect(
      playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: 'h264',
        targetVideoCodec: 'h264',
        transcodeReasons: 'SubtitleCodecNotSupported'
      })
    ).toBe('Transcode')
  })

  it('is Transcode when the bitrate cap forces a re-encode', () => {
    expect(
      playMethodFor({
        hasTranscodingUrl: true,
        sourceVideoCodec: 'h264',
        targetVideoCodec: 'h264',
        transcodeReasons: 'ContainerBitrateExceedsLimit'
      })
    ).toBe('Transcode')
  })
})
