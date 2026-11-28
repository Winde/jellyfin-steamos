import type { PlaybackCapabilities } from '@shared/types'

export interface DeviceProfile {
  Name: string
  MaxStreamingBitrate: number
  MaxStaticBitrate: number
  DirectPlayProfiles: {
    Container: string
    Type: 'Video' | 'Audio'
    VideoCodec?: string
    AudioCodec?: string
  }[]
  TranscodingProfiles: {
    Container: string
    Type: 'Video' | 'Audio'
    VideoCodec?: string
    AudioCodec?: string
    Protocol: 'hls'
    Context: 'Streaming'
    MaxAudioChannels: string
    MinSegments: number
    BreakOnNonKeyFrames: boolean
  }[]
  SubtitleProfiles: { Format: string; Method: 'External' | 'Encode' | 'Embed' }[]
  CodecProfiles?: {
    Type: 'Video'
    Codec: string
    Conditions: {
      Condition: 'EqualsAny'
      Property: 'VideoRangeType'
      Value: string
      IsRequired: boolean
    }[]
  }[]
}

export const DEFAULT_CAPABILITIES: PlaybackCapabilities = {
  hevc: false,
  av1: true,
  vp9: true,
  ac3: false,
  eac3: false
}

const TEXT_SUBTITLE_CODECS = new Set([
  'srt',
  'subrip',
  'ass',
  'ssa',
  'webvtt',
  'vtt',
  'mov_text',
  'text',
  'tx3g'
])

const IMAGE_SUBTITLE_CODECS = new Set(['pgssub', 'pgs', 'dvdsub', 'vobsub', 'dvbsub', 'dvb_subtitle'])

export function buildDeviceProfile(
  capabilities: PlaybackCapabilities = DEFAULT_CAPABILITIES,
  maxBitrate = 20_000_000,
  hdrAllowed = false
): DeviceProfile {
  const video = ['h264', capabilities.hevc && 'hevc', capabilities.av1 && 'av1', capabilities.vp9 && 'vp9']
    .filter(Boolean)
    .join(',')
  const audio = ['aac', 'mp3', 'opus', 'flac', 'vorbis', capabilities.ac3 && 'ac3', capabilities.eac3 && 'eac3']
    .filter(Boolean)
    .join(',')

  const profile: DeviceProfile = {
    Name: 'Jellyfin TV (Chromium)',
    MaxStreamingBitrate: maxBitrate,
    MaxStaticBitrate: Math.max(maxBitrate * 2, 40_000_000),
    DirectPlayProfiles: [
      { Container: 'mp4,mov,m4v', Type: 'Video', VideoCodec: video, AudioCodec: audio },
      { Container: 'webm', Type: 'Video', VideoCodec: 'vp8,vp9,av1', AudioCodec: 'opus,vorbis' },
      {
        Container: 'mp3,aac,flac,opus,ogg,wav',
        Type: 'Audio',
        AudioCodec: 'mp3,aac,flac,opus,vorbis'
      }
    ],
    TranscodingProfiles: [
      {
        Container: 'ts',
        Type: 'Video',
        VideoCodec: 'h264',
        AudioCodec: 'aac',
        Protocol: 'hls',
        Context: 'Streaming',
        MaxAudioChannels: '2',
        MinSegments: 2,
        BreakOnNonKeyFrames: true
      }
    ],
    SubtitleProfiles: [
      { Format: 'srt', Method: 'External' },
      { Format: 'subrip', Method: 'External' },
      { Format: 'ass', Method: 'External' },
      { Format: 'ssa', Method: 'External' },
      { Format: 'webvtt', Method: 'External' },
      { Format: 'vtt', Method: 'External' },
      { Format: 'mov_text', Method: 'External' },
      { Format: 'pgssub', Method: 'Encode' },
      { Format: 'dvdsub', Method: 'Encode' },
      { Format: 'dvbsub', Method: 'Encode' }
    ]
  }

  // Without an HDR-capable display (or with HDR turned off), advertise SDR
  // only. Jellyfin then converts HDR10/HLG sources instead of sending a stream
  // the display would wash out.
  if (!hdrAllowed) {
    profile.CodecProfiles = video.split(',').map((codec) => ({
      Type: 'Video',
      Codec: codec,
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoRangeType',
          Value: 'SDR',
          IsRequired: true
        }
      ]
    }))
  }

  return profile
}

export function ticks(ms: number): number {
  return Math.round(Math.max(0, ms) * 10_000)
}

export function msFromTicks(value: number | undefined | null): number {
  return Math.round((value ?? 0) / 10_000)
}

export function resolveServerUrl(serverUrl: string, pathOrUrl: string): string {
  return new URL(pathOrUrl, serverUrl.endsWith('/') ? serverUrl : `${serverUrl}/`).toString()
}

export function isTextSubtitle(codec: string | undefined, isText: boolean | undefined): boolean {
  if (isText) return true
  if (!codec) return false
  return TEXT_SUBTITLE_CODECS.has(codec.toLowerCase())
}

export function isImageSubtitle(codec: string | undefined): boolean {
  return Boolean(codec && IMAGE_SUBTITLE_CODECS.has(codec.toLowerCase()))
}

export function normalizeServerUrl(value: string): string {
  let url = value.trim()
  if (!url) throw new Error('Enter a server address.')
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`
  return url.replace(/\/+$/, '')
}

export function streamUrl(
  serverUrl: string,
  itemId: string,
  mediaSourceId: string,
  deviceId: string,
  token: string
): string {
  const params = new URLSearchParams({
    static: 'true',
    mediaSourceId,
    deviceId,
    api_key: token
  })
  return `${serverUrl}/Videos/${encodeURIComponent(itemId)}/stream?${params.toString()}`
}

export function subtitleUrl(
  serverUrl: string,
  itemId: string,
  mediaSourceId: string,
  index: number,
  token: string
): string {
  const params = new URLSearchParams({ api_key: token })
  return `${serverUrl}/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${index}/Stream.vtt?${params.toString()}`
}
