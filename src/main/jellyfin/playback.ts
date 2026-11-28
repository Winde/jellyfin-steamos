import type { PlayMethod } from '@shared/types'

export interface PlaybackSignals {
  hasTranscodingUrl: boolean
  sourceVideoCodec?: string | null
  targetVideoCodec?: string | null
  sourceAudioCodec?: string | null
  targetAudioCodec?: string | null
  transcodeReasons?: string | null
}

/** Reasons that mean the server is re-encoding video, not just remuxing. */
const VIDEO_REASONS =
  /(videocodec|videorangetype|videobitdepth|videoprofile|videolevel|videoresolution|videoframerate|videobitrate|containerbitrate|subtitlecodec)/i

function codec(value: string | null | undefined): string {
  const text = String(value || '').toLowerCase()
  if (text === 'h265') return 'hevc'
  if (text === 'avc') return 'h264'
  return text
}

/**
 * DirectPlay means no server processing. DirectStream is a container/audio
 * remux with the video copied, which is much cheaper than a Transcode. The
 * server's TranscodeReasons are more reliable than the target URL alone.
 */
export function playMethodFor(signals: PlaybackSignals): PlayMethod {
  if (!signals.hasTranscodingUrl) return 'DirectPlay'
  if (VIDEO_REASONS.test(signals.transcodeReasons || '')) return 'Transcode'
  const source = codec(signals.sourceVideoCodec)
  const target = codec(signals.targetVideoCodec)
  if (source && target && source !== target) return 'Transcode'
  return 'DirectStream'
}
