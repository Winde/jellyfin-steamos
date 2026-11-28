import type { PlaybackCapabilities } from './types'

/** Audio codecs Chromium cannot decode but the FFmpeg sidecar can remux. */
export const SIDECAR_AUDIO_CODECS = new Set(['ac3', 'eac3', 'dts', 'dca', 'truehd'])

function normaliseCodec(value: string | null | undefined): string {
  const codec = String(value || '').toLowerCase()
  if (codec === 'h265') return 'hevc'
  if (codec === 'avc') return 'h264'
  return codec
}

export function needsSidecarAudio(
  codec: string | null | undefined,
  capabilities: PlaybackCapabilities | undefined
): boolean {
  const value = normaliseCodec(codec)
  if (!SIDECAR_AUDIO_CODECS.has(value)) return false
  if (value === 'ac3' && capabilities?.ac3) return false
  if (value === 'eac3' && capabilities?.eac3) return false
  return true
}

export function videoSupportedByChromium(
  codec: string | null | undefined,
  capabilities: PlaybackCapabilities | undefined
): boolean {
  const value = normaliseCodec(codec)
  const h264 = capabilities?.h264 !== false
  const allowed = ['h264', 'hevc', 'av1', 'vp9'].filter((candidate) =>
    candidate === 'h264'
      ? h264
      : candidate === 'hevc'
        ? capabilities?.hevc
        : candidate === 'av1'
          ? capabilities?.av1
          : capabilities?.vp9
  )
  return allowed.includes(value)
}

export interface SidecarEligibility {
  audioCodec: string | null | undefined
  videoCodec: string | null | undefined
  videoRange: string | null | undefined
  hdrAllowed: boolean
  subtitleIsImage: boolean
  capabilities: PlaybackCapabilities | undefined
}

/**
 * The sidecar is only safe when FFmpeg can copy the video into MP4 and the
 * only unsupported part is audio. The source container does not matter: FFmpeg
 * reads it and writes fMP4, so MKV (or another demuxable container) is fine.
 * HDR-on-SDR, image subtitles and legacy video stay on the server path.
 */
export function sidecarEligible(input: SidecarEligibility): boolean {
  if (!needsSidecarAudio(input.audioCodec, input.capabilities)) return false
  if (!videoSupportedByChromium(input.videoCodec, input.capabilities)) return false
  const range = String(input.videoRange || 'SDR').toUpperCase()
  if (!input.hdrAllowed && range !== 'SDR') return false
  if (input.subtitleIsImage) return false
  return true
}

/** The local stream URL with the absolute start position in seconds. */
export function localStreamUrl(base: string, startSeconds: number): string {
  const url = new URL(base)
  url.searchParams.set('start', String(Math.max(0, Math.floor(startSeconds))))
  return url.toString()
}
