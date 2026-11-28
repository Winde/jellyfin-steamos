import { describe, expect, it } from 'vitest'
import { hdrSupportFrom } from './hdr'

describe('HDR detection', () => {
  it('reports HDR when the display exposes a high dynamic range', () => {
    const hdr = hdrSupportFrom({
      dynamicRange: true,
      videoDynamicRange: true,
      colorDepth: 30,
      colorGamut: 'rec2020'
    })
    expect(hdr.supported).toBe(true)
    expect(hdr.summary).toBe('HDR · 30-bit · Rec.2020')
  })

  it('does not claim HDR for an 8-bit SDR display', () => {
    const sdr = hdrSupportFrom({
      dynamicRange: false,
      videoDynamicRange: false,
      colorDepth: 24,
      colorGamut: 'srgb'
    })
    expect(sdr.supported).toBe(false)
    expect(sdr.summary).toBe('SDR · 24-bit · sRGB')
  })
})
