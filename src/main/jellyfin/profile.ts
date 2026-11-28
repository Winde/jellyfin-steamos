import type { PlaybackCapabilities } from '@shared/types'

export type ProfileConditionName =
  | 'EqualsAny'
  | 'NotEquals'
  | 'Equals'
  | 'LessThanEqual'
  | 'GreaterThanEqual'

export interface ProfileCondition {
  Condition: ProfileConditionName
  Property: string
  Value: string
  IsRequired: boolean
}

export interface CodecProfile {
  Type: 'Video' | 'VideoAudio' | 'Audio'
  Codec?: string
  Conditions: ProfileCondition[]
}

export interface DirectPlayProfile {
  Container: string
  Type: 'Video' | 'Audio'
  VideoCodec?: string
  AudioCodec?: string
}

export interface TranscodingProfile {
  Container: string
  Type: 'Video' | 'Audio'
  VideoCodec?: string
  AudioCodec?: string
  Protocol: 'hls'
  Context: 'Streaming'
  MaxAudioChannels: string
  MinSegments: number
  BreakOnNonKeyFrames: boolean
}

export interface DeviceProfile {
  Name: string
  MaxStreamingBitrate: number
  MaxStaticBitrate: number
  DirectPlayProfiles: DirectPlayProfile[]
  TranscodingProfiles: TranscodingProfile[]
  SubtitleProfiles: { Format: string; Method: 'External' | 'Encode' | 'Embed' }[]
  CodecProfiles: CodecProfile[]
}

export const DEFAULT_CAPABILITIES: PlaybackCapabilities = {
  h264: true,
  hevc: false,
  hevc10: false,
  av1: true,
  av110: false,
  vp9: true,
  ac3: false,
  eac3: false,
  mkv: false,
  hdr: false,
  maxAudioChannels: 2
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
  maxBitrate = 120_000_000,
  hdrAllowed = false,
  audioSidecar = false
): DeviceProfile {
  // Older callers and tests may not set h264; the renderer always does. Treat
  // only an explicit false as "cannot play H.264".
  const h264 = capabilities.h264 !== false
  const hevc = capabilities.hevc === true
  const hevc10 = capabilities.hevc10 === true && hevc
  const av1 = capabilities.av1 === true
  const av110 = capabilities.av110 === true && av1
  const vp9 = capabilities.vp9 === true
  const maxAudioChannels = Math.max(2, Math.min(8, capabilities.maxAudioChannels ?? 2))

  const videoCodecs = [h264 && 'h264', hevc && 'hevc', av1 && 'av1', vp9 && 'vp9']
    .filter(Boolean)
    .join(',')
  const audioCodecs = [
    'aac',
    'mp3',
    'opus',
    'flac',
    'vorbis',
    capabilities.ac3 && 'ac3',
    capabilities.eac3 && 'eac3',
    ...(audioSidecar ? ['ac3', 'eac3', 'dca', 'dts', 'truehd'] : [])
  ]
    .filter((codec): codec is string => Boolean(codec))
    .filter((codec, index, all) => all.indexOf(codec) === index)
    .join(',')

  const directPlayProfiles: DirectPlayProfile[] = []
  if (videoCodecs) {
    directPlayProfiles.push({
      Container: 'mp4,mov,m4v',
      Type: 'Video',
      VideoCodec: videoCodecs,
      AudioCodec: audioCodecs
    })
    directPlayProfiles.push({
      Container: 'webm',
      Type: 'Video',
      VideoCodec: ['vp8', vp9 && 'vp9', av1 && 'av1'].filter(Boolean).join(','),
      AudioCodec: 'opus,vorbis'
    })
    if (capabilities.mkv === true) {
      directPlayProfiles.push({
        Container: 'mkv',
        Type: 'Video',
        VideoCodec: videoCodecs,
        AudioCodec: audioCodecs
      })
    }
  }
  directPlayProfiles.push({
    Container: 'mp3,aac,flac,opus,ogg,wav',
    Type: 'Audio',
    AudioCodec: 'mp3,aac,flac,opus,vorbis'
  })

  const transcodingProfiles: TranscodingProfile[] = []
  if (videoCodecs) {
    // fMP4 HLS lets the server copy HEVC/AV1/VP9 into the segment container
    // instead of re-encoding to H.264. Jellyfin Web uses the same shape.
    transcodingProfiles.push({
      Container: 'mp4',
      Type: 'Video',
      VideoCodec: videoCodecs,
      AudioCodec: 'aac',
      Protocol: 'hls',
      Context: 'Streaming',
      MaxAudioChannels: String(maxAudioChannels),
      MinSegments: 2,
      BreakOnNonKeyFrames: true
    })
    if (h264) {
      transcodingProfiles.push({
        Container: 'ts',
        Type: 'Video',
        VideoCodec: 'h264',
        AudioCodec: 'aac',
        Protocol: 'hls',
        Context: 'Streaming',
        MaxAudioChannels: String(maxAudioChannels),
        MinSegments: 2,
        BreakOnNonKeyFrames: true
      })
    }
  }

  const codecProfiles: CodecProfile[] = []
  if (h264) {
    codecProfiles.push({
      Type: 'Video',
      Codec: 'h264',
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoProfile',
          Value: 'high|main|baseline|constrained baseline',
          IsRequired: false
        },
        {
          // H.264 is SDR here; HDR H.264 is rare and not advertised.
          Condition: 'EqualsAny',
          Property: 'VideoRangeType',
          Value: 'SDR',
          IsRequired: false
        },
        {
          Condition: 'LessThanEqual',
          Property: 'VideoLevel',
          Value: '51',
          IsRequired: false
        },
        {
          Condition: 'NotEquals',
          Property: 'IsInterlaced',
          Value: 'true',
          IsRequired: false
        }
      ]
    })
  }
  if (hevc) {
    codecProfiles.push({
      Type: 'Video',
      Codec: 'hevc',
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoProfile',
          Value: hevc10 ? 'main|main 10' : 'main',
          IsRequired: false
        },
        {
          Condition: 'EqualsAny',
          Property: 'VideoRangeType',
          Value: hdrAllowed && hevc10 ? 'SDR|HDR10|HDR10Plus|HLG' : 'SDR',
          IsRequired: false
        },
        {
          Condition: 'LessThanEqual',
          Property: 'VideoLevel',
          Value: '153',
          IsRequired: false
        },
        {
          Condition: 'NotEquals',
          Property: 'IsInterlaced',
          Value: 'true',
          IsRequired: false
        }
      ]
    })
  }
  if (av1) {
    codecProfiles.push({
      Type: 'Video',
      Codec: 'av1',
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoProfile',
          Value: 'main',
          IsRequired: false
        },
        {
          Condition: 'EqualsAny',
          Property: 'VideoRangeType',
          Value: hdrAllowed && av110 ? 'SDR|HDR10|HDR10Plus|HLG' : 'SDR',
          IsRequired: false
        },
        {
          Condition: 'LessThanEqual',
          Property: 'VideoLevel',
          Value: '19',
          IsRequired: false
        }
      ]
    })
  }
  if (vp9) {
    codecProfiles.push({
      Type: 'Video',
      Codec: 'vp9',
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoRangeType',
          Value: hdrAllowed ? 'SDR|HDR10|HDR10Plus|HLG' : 'SDR',
          IsRequired: false
        }
      ]
    })
  }

  return {
    Name: 'Jellyfin TV (Chromium)',
    MaxStreamingBitrate: maxBitrate,
    MaxStaticBitrate: Math.max(maxBitrate, 100_000_000),
    DirectPlayProfiles: directPlayProfiles,
    TranscodingProfiles: transcodingProfiles,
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
    ],
    CodecProfiles: codecProfiles
  }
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
