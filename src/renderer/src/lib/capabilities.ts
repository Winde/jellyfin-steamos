import type { PlaybackCapabilities } from '@shared/types'
import { detectHdr } from './hdr'

/** Probe the platform once; the main process builds the device profile from it. */
export function detectCapabilities(): PlaybackCapabilities {
  const supported = (type: string): boolean => {
    try {
      return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type)
    } catch {
      return false
    }
  }
  return {
    hevc: supported('video/mp4; codecs="hvc1.1.6.L153.B0"'),
    av1: supported('video/mp4; codecs="av01.0.05M.08"'),
    vp9: supported('video/webm; codecs="vp9"'),
    ac3: supported('audio/mp4; codecs="ac-3"'),
    eac3: supported('audio/mp4; codecs="ec-3"'),
    hdr: detectHdr().supported
  }
}
