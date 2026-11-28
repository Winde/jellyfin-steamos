import { describe, expect, it } from 'vitest'
import { UNLIMITED_BITRATE } from '@shared/settings'
import {
  buildDeviceProfile,
  buildNativeDeviceProfile,
  DEFAULT_CAPABILITIES,
  msFromTicks,
  nativeStreamUrl,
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
      Container: 'mp4',
      Protocol: 'hls',
      VideoCodec: expect.stringContaining('h264'),
      AudioCodec: 'aac'
    })
    expect(profile.TranscodingProfiles.find((item) => item.Container === 'ts')).toMatchObject({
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
    expect(profile.DirectPlayProfiles.some((item) => item.Container === 'mkv')).toBe(false)
  })

  it('adds MKV direct play when the runtime can play Matroska', () => {
    const profile = buildDeviceProfile(
      { ...DEFAULT_CAPABILITIES, mkv: true, hevc: true },
      20_000_000
    )
    const mkv = profile.DirectPlayProfiles.find((item) => item.Container === 'mkv')
    expect(mkv?.VideoCodec).toContain('hevc')
    expect(mkv?.AudioCodec).toContain('aac')
  })

  it('uses fMP4 HLS with the supported video codecs for remuxing', () => {
    const profile = buildDeviceProfile(
      { ...DEFAULT_CAPABILITIES, hevc: true, hevc10: true },
      20_000_000
    )
    const fmp4 = profile.TranscodingProfiles.find((item) => item.Container === 'mp4')
    expect(fmp4?.VideoCodec).toContain('hevc')
    expect(fmp4?.VideoCodec).toContain('h264')
    expect(fmp4?.MaxAudioChannels).toBe('2')
  })

  it('asks the server for SDR when HDR is off or unavailable', () => {
    const profile = buildDeviceProfile(
      { ...DEFAULT_CAPABILITIES, hevc: true, hevc10: true },
      20_000_000,
      false
    )
    const hevc = profile.CodecProfiles.find((item) => item.Codec === 'hevc')
    expect(hevc?.Conditions).toContainEqual({
      Condition: 'EqualsAny',
      Property: 'VideoRangeType',
      Value: 'SDR',
      IsRequired: false
    })
  })

  it('allows HDR ranges when the display and Main 10 support them', () => {
    const profile = buildDeviceProfile(
      { ...DEFAULT_CAPABILITIES, hevc: true, hevc10: true },
      20_000_000,
      true
    )
    const hevc = profile.CodecProfiles.find((item) => item.Codec === 'hevc')
    expect(hevc?.Conditions).toContainEqual({
      Condition: 'EqualsAny',
      Property: 'VideoRangeType',
      Value: 'SDR|HDR10|HDR10Plus|HLG',
      IsRequired: false
    })
  })
})

describe('native mpv profile', () => {
  it('advertises broad containers and codecs with no restrictive profiles', () => {
    const profile = buildNativeDeviceProfile(UNLIMITED_BITRATE)
    const video = profile.DirectPlayProfiles.find((item) => item.Type === 'Video')
    expect(profile.Name).toContain('mpv')
    expect(profile.MaxStreamingBitrate).toBe(UNLIMITED_BITRATE)
    expect(profile.MaxStaticBitrate).toBeGreaterThanOrEqual(UNLIMITED_BITRATE)
    expect(video?.Container).toContain('mkv')
    expect(video?.Container).toContain('m2ts')
    expect(video?.VideoCodec).toContain('hevc')
    expect(video?.VideoCodec).toContain('av1')
    expect(video?.AudioCodec).toContain('truehd')
    expect(video?.AudioCodec).toContain('dts')
    expect(profile.CodecProfiles).toEqual([])
  })

  it('never burns subtitles into the video', () => {
    const profile = buildNativeDeviceProfile(UNLIMITED_BITRATE)
    expect(profile.SubtitleProfiles.every((item) => item.Method !== 'Encode')).toBe(true)
    expect(profile.SubtitleProfiles.find((item) => item.Format === 'srt')?.Method).toBe('External')
    expect(profile.SubtitleProfiles.find((item) => item.Format === 'pgssub')?.Method).toBe('Embed')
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

  it('removes the token from URLs handed to mpv', () => {
    const url = nativeStreamUrl(
      'http://media.local:8096/Videos/abc/stream?static=true&mediaSourceId=src&api_key=secret%20token'
    )
    expect(url).not.toContain('secret')
    expect(url).not.toContain('api_key')
    expect(url).toContain('static=true')
    expect(url).toContain('mediaSourceId=src')
    expect(nativeStreamUrl('not a url?api_key=secret&x=1')).toBe('not a url?x=1')
  })

  it('strips every token spelling the server may use', () => {
    const url = nativeStreamUrl(
      'http://media.local/stream?ApiKey=a&apikey=b&token=c&access_token=d&X-Emby-Token=e&mediaSourceId=src#t=10'
    )
    const params = new URL(url).searchParams
    expect([...params.keys()]).toEqual(['mediaSourceId'])
    expect(params.get('mediaSourceId')).toBe('src')
    expect(new URL(url).hash).toBe('#t=10')
    expect(nativeStreamUrl('http://x/stream?TOKEN=a&x=1')).toBe('http://x/stream?x=1')
  })
})
