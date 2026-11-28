import type { PlaybackCapabilities } from '@shared/types'
import { detectHdr } from './hdr'

function maxAudioChannels(): number {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return 2
    const context = new AudioContextClass()
    const channels = context.destination.maxChannelCount || 2
    void context.close()
    return Math.max(2, Math.min(8, channels))
  } catch {
    return 2
  }
}

/** Probe the platform once; the main process builds the device profile from it. */
export function detectCapabilities(): PlaybackCapabilities {
  const video = document.createElement('video')
  const mse = (type: string): boolean => {
    try {
      return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(type)
    } catch {
      return false
    }
  }
  const canPlay = (element: HTMLMediaElement, type: string): boolean => {
    try {
      return Boolean(element.canPlayType(type).replace(/no/, ''))
    } catch {
      return false
    }
  }
  return {
    h264: canPlay(video, 'video/mp4; codecs="avc1.640033"'),
    hevc: mse('video/mp4; codecs="hvc1.1.6.L153.B0"'),
    hevc10: mse('video/mp4; codecs="hvc1.2.4.L153.B0"'),
    av1: mse('video/mp4; codecs="av01.0.05M.08"'),
    av110: mse('video/mp4; codecs="av01.0.05M.10"'),
    vp9: mse('video/webm; codecs="vp9"'),
    ac3: mse('audio/mp4; codecs="ac-3"'),
    eac3: mse('audio/mp4; codecs="ec-3"'),
    mkv:
      canPlay(video, 'video/x-matroska') ||
      canPlay(video, 'video/mkv'),
    hdr: detectHdr().supported,
    maxAudioChannels: maxAudioChannels()
  }
}
