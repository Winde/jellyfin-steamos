import { describe, expect, it } from 'vitest'
import { hdrAllowedFor, hdrDisplayFrom } from './display'

describe('display HDR detection', () => {
  it('treats an 8-bit sRGB display as SDR', () => {
    const display = hdrDisplayFrom({
      colorSpace: '{primaries:BT709, transfer:SRGB, matrix:RGB, range:FULL}',
      colorDepth: 24,
      depthPerComponent: 8
    })
    expect(display.hdr).toBe(false)
    expect(display.summary).toBe('SDR · 8-bit · sRGB')
  })

  it('treats a 10-bit PQ/BT.2020 display as HDR', () => {
    const display = hdrDisplayFrom({
      colorSpace: '{primaries:BT2020, transfer:PQ, matrix:RGB, range:FULL}',
      colorDepth: 30,
      depthPerComponent: 10
    })
    expect(display.hdr).toBe(true)
    expect(display.summary).toBe('HDR · 10-bit · Rec.2020')
  })

  it('detects HLG even when the per-component depth is not reported', () => {
    expect(
      hdrDisplayFrom({ colorSpace: '{primaries:BT2020, transfer:HLG}', colorDepth: 30 }).hdr
    ).toBe(true)
  })

  it('lets force HDR bypass a false-negative detection, but off always wins', () => {
    expect(hdrAllowedFor('auto', false)).toBe(false)
    expect(hdrAllowedFor('auto', true)).toBe(true)
    expect(hdrAllowedFor('force', false)).toBe(true)
    expect(hdrAllowedFor('off', true)).toBe(false)
  })
})
