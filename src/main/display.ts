import type { DisplayInfo, HdrMode } from '@shared/types'

export interface DisplaySignals {
  colorSpace?: string
  colorDepth?: number
  depthPerComponent?: number
}

/**
 * Electron's display descriptor carries the colour space and bit depth. HDR
 * displays report at least 10 bits per component, or a PQ/HLG/BT.2020 space;
 * the renderer's dynamic-range media query is a second signal.
 */
export function hdrDisplayFrom(signals: DisplaySignals): DisplayInfo {
  const colorSpace = signals.colorSpace ?? ''
  const bits =
    signals.depthPerComponent ||
    (signals.colorDepth ? Math.round(signals.colorDepth / 3) : 0)
  const hdr = bits >= 10 || /(pq|hlg|bt2020|rec2020|hdr)/i.test(colorSpace)
  const gamut = /(bt2020|rec2020)/i.test(colorSpace)
    ? 'Rec.2020'
    : /p3/i.test(colorSpace)
      ? 'Display P3'
      : 'sRGB'
  return {
    hdr,
    colorDepth: signals.colorDepth ?? 0,
    depthPerComponent: signals.depthPerComponent ?? 0,
    colorSpace,
    summary: `${hdr ? 'HDR' : 'SDR'} · ${bits}-bit · ${gamut}`
  }
}

/** Force HDR deliberately bypasses a false-negative display signal. */
export function hdrAllowedFor(mode: HdrMode, detected: boolean): boolean {
  return mode !== 'off' && (detected || mode === 'force')
}
