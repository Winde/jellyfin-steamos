import { describe, expect, it } from 'vitest'
import { episodeAvailabilityLabel, isFutureDate, shortDate } from './format'

describe('episode availability', () => {
  it('formats Jellyfin air dates as a short UTC day', () => {
    expect(shortDate('2026-12-05T00:00:00.000Z')).toBe('5 Dec')
    expect(shortDate('not a date')).toBeNull()
  })

  it('labels released but absent episodes as missing with their air date', () => {
    expect(episodeAvailabilityLabel('2000-01-01T00:00:00.000Z', false)).toBe(
      'Missing - Air Date 1 Jan'
    )
    expect(episodeAvailabilityLabel(null, false)).toBe('Missing')
    expect(episodeAvailabilityLabel('not a date', false)).toBe('Missing')
  })

  it('labels unaired episodes with their air date', () => {
    expect(episodeAvailabilityLabel('2099-12-05T00:00:00.000Z', false)).toBe('Airs 5 Dec')
    expect(episodeAvailabilityLabel(null, false)).toBe('Missing')
  })

  it('leaves available episodes unlabelled', () => {
    expect(episodeAvailabilityLabel('2099-12-05T00:00:00.000Z', true)).toBeNull()
    expect(episodeAvailabilityLabel('2099-12-05T00:00:00.000Z', undefined)).toBeNull()
  })

  it('detects future dates only', () => {
    expect(isFutureDate('2099-12-05T00:00:00.000Z')).toBe(true)
    expect(isFutureDate('2000-01-01T00:00:00.000Z')).toBe(false)
    expect(isFutureDate(null)).toBe(false)
  })
})
