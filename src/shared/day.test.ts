import { describe, expect, it } from 'vitest'
import {
  addDays,
  dayRange,
  isDay,
  localDay,
  sourceDay,
  startOfWeek,
  weekDays
} from './day'

describe('calendar days', () => {
  it('validates plain days', () => {
    expect(isDay('2026-11-30')).toBe(true)
    expect(isDay('2026-02-30')).toBe(false)
    expect(isDay('30-11-2026')).toBe(false)
    expect(isDay(null)).toBe(false)
  })

  it('adds days across months and years', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
  })

  it('builds inclusive ranges', () => {
    expect(dayRange('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02'
    ])
    expect(dayRange('2026-11-30', '2026-11-29')).toEqual([])
  })

  it('starts weeks on Monday or Sunday', () => {
    // 2026-11-30 is a Monday.
    expect(startOfWeek('2026-12-02', 'monday')).toBe('2026-11-30')
    expect(startOfWeek('2026-11-30', 'monday')).toBe('2026-11-30')
    expect(startOfWeek('2026-12-02', 'sunday')).toBe('2026-11-29')
    expect(weekDays('2026-12-02', 'monday')).toHaveLength(7)
    expect(weekDays('2026-12-02', 'monday')[6]).toBe('2026-12-06')
  })

  it('reads the date part of a server timestamp', () => {
    expect(sourceDay('2026-12-01T00:00:00.0000000Z')).toBe('2026-12-01')
    expect(sourceDay('2026-12-01')).toBe('2026-12-01')
    expect(sourceDay(null)).toBeNull()
    expect(sourceDay('not a date')).toBeNull()
  })

  it('uses the device day for today', () => {
    expect(localDay(new Date(2026, 10, 30, 23, 30))).toBe('2026-11-30')
    expect(localDay(new Date(2026, 0, 1, 0, 5))).toBe('2026-01-01')
  })
})
