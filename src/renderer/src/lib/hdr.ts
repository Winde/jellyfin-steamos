export interface HdrSupport {
  supported: boolean
  dynamicRange: boolean
  videoDynamicRange: boolean
  colorDepth: number
  colorGamut: 'rec2020' | 'p3' | 'srgb'
  summary: string
}

/**
 * The display's HDR signal. Chromium exposes it through the dynamic-range
 * media features; colour depth and gamut are shown as supporting detail.
 */
export function hdrSupportFrom(signals: {
  dynamicRange: boolean
  videoDynamicRange: boolean
  colorDepth: number
  colorGamut: 'rec2020' | 'p3' | 'srgb'
}): HdrSupport {
  const supported = signals.dynamicRange || signals.videoDynamicRange
  const gamut =
    signals.colorGamut === 'rec2020'
      ? 'Rec.2020'
      : signals.colorGamut === 'p3'
        ? 'Display P3'
        : 'sRGB'
  return {
    ...signals,
    supported,
    summary: `${supported ? 'HDR' : 'SDR'} · ${signals.colorDepth}-bit · ${gamut}`
  }
}

export function detectHdr(): HdrSupport {
  if (typeof window === 'undefined') {
    return hdrSupportFrom({
      dynamicRange: false,
      videoDynamicRange: false,
      colorDepth: 0,
      colorGamut: 'srgb'
    })
  }
  const matches = (query: string): boolean => {
    try {
      return window.matchMedia(query).matches
    } catch {
      return false
    }
  }
  const colorGamut = matches('(color-gamut: rec2020)')
    ? 'rec2020'
    : matches('(color-gamut: p3)')
      ? 'p3'
      : 'srgb'
  return hdrSupportFrom({
    dynamicRange: matches('(dynamic-range: high)'),
    videoDynamicRange: matches('(video-dynamic-range: high)'),
    colorDepth: window.screen?.colorDepth ?? 0,
    colorGamut
  })
}
