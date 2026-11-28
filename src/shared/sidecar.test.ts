import { describe, expect, it } from 'vitest'
import { DEFAULT_CAPABILITIES } from '../main/jellyfin/profile'
import { localStreamUrl, needsSidecarAudio, sidecarEligible } from './sidecar'

const caps = { ...DEFAULT_CAPABILITIES, mkv: true, hevc: true }

describe('sidecar audio selection', () => {
  it('needs the sidecar for EAC3/AC3/TrueHD/DTS when Chromium cannot play them', () => {
    expect(needsSidecarAudio('eac3', caps)).toBe(true)
    expect(needsSidecarAudio('ac3', caps)).toBe(true)
    expect(needsSidecarAudio('truehd', caps)).toBe(true)
    expect(needsSidecarAudio('dts', caps)).toBe(true)
  })

  it('does not need it for AAC or for a codec the runtime reports', () => {
    expect(needsSidecarAudio('aac', caps)).toBe(false)
    expect(needsSidecarAudio('eac3', { ...caps, eac3: true })).toBe(false)
  })
})

describe('sidecar eligibility', () => {
  const base = {
    audioCodec: 'eac3',
    videoCodec: 'hevc',
    videoRange: 'SDR',
    hdrAllowed: false,
    subtitleIsImage: false,
    capabilities: caps
  }

  it('accepts a supported video with an unsupported audio track', () => {
    expect(sidecarEligible(base)).toBe(true)
  })

  it('accepts a source container Chromium cannot open because FFmpeg remuxes it', () => {
    expect(sidecarEligible({ ...base, capabilities: { ...caps, mkv: false } })).toBe(true)
  })

  it('rejects image subtitles and HDR on SDR', () => {
    expect(sidecarEligible({ ...base, subtitleIsImage: true })).toBe(false)
    expect(sidecarEligible({ ...base, videoRange: 'HDR10' })).toBe(false)
    expect(sidecarEligible({ ...base, videoRange: 'HDR10', hdrAllowed: true })).toBe(true)
  })

  it('rejects legacy video and audio Chromium already handles', () => {
    expect(sidecarEligible({ ...base, videoCodec: 'mpeg4' })).toBe(false)
    expect(sidecarEligible({ ...base, audioCodec: 'aac' })).toBe(false)
  })
})

describe('local stream URL', () => {
  it('adds the absolute start position', () => {
    expect(localStreamUrl('http://127.0.0.1:123/s/abc/stream', 91.7)).toBe(
      'http://127.0.0.1:123/s/abc/stream?start=91'
    )
  })
})
