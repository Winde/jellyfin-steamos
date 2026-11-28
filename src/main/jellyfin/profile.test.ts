import { describe, expect, it } from 'vitest'
import {
  buildDeviceProfile,
  msFromTicks,
  normalizeServerUrl,
  resolveServerUrl,
  streamUrl,
  ticks
} from './profile'

describe('device profile', () => {
  it('builds a Chromium profile that transcodes to HLS H.264', () => {
    const profile = buildDeviceProfile(undefined, 12_000_000)
    expect(profile.MaxStreamingBitrate).toBe(12_000_000)
    expect(profile.DirectPlayProfiles[0].Container).toContain('mp4')
    expect(profile.DirectPlayProfiles[0].VideoCodec).toContain('h264')
    expect(profile.TranscodingProfiles[0]).toMatchObject({
      Container: 'ts',
      Protocol: 'hls',
      VideoCodec: 'h264',
      AudioCodec: 'aac'
    })
    expect(profile.SubtitleProfiles.find((item) => item.Format === 'pgssub')?.Method).toBe('Encode')
    expect(profile.SubtitleProfiles.find((item) => item.Format === 'srt')?.Method).toBe('External')
  })

  it('only advertises codecs the platform reports', () => {
    const profile = buildDeviceProfile(
      { hevc: false, av1: false, vp9: true, ac3: false, eac3: false },
      8_000_000
    )
    expect(profile.DirectPlayProfiles[0].VideoCodec).toBe('h264,vp9')
    expect(profile.DirectPlayProfiles[0].AudioCodec).not.toContain('ac3')
  })

  it('asks the server for SDR when HDR is off or unavailable', () => {
    const profile = buildDeviceProfile(undefined, 20_000_000, false)
    expect(profile.CodecProfiles?.[0].Conditions).toContainEqual({
      Condition: 'EqualsAny',
      Property: 'VideoRangeType',
      Value: 'SDR',
      IsRequired: true
    })
  })

  it('allows HDR ranges when the display and setting enable them', () => {
    const profile = buildDeviceProfile(undefined, 20_000_000, true)
    expect(profile.CodecProfiles).toBeUndefined()
  })
})

describe('server helpers', () => {
  it('normalizes addresses and resolves relative URLs', () => {
    expect(normalizeServerUrl('media.local:8096/')).toBe('http://media.local:8096')
    expect(resolveServerUrl('https://jellyfin.example.com/base', '/videos/1/master.m3u8')).toBe(
      'https://jellyfin.example.com/videos/1/master.m3u8'
    )
  })

  it('converts ticks and builds a direct-play URL', () => {
    expect(ticks(1500)).toBe(15_000_000)
    expect(msFromTicks(15_000_000)).toBe(1500)
    const url = streamUrl('http://media.local:8096', 'abc', 'src', 'device', 'token')
    expect(url).toContain('/Videos/abc/stream?')
    expect(url).toContain('static=true')
    expect(url).toContain('mediaSourceId=src')
    expect(url).toContain('api_key=token')
  })
})
