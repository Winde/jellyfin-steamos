import type { CalendarWeekStart } from './calendar'

/**
 * Calendar days are plain `YYYY-MM-DD` strings. Jellyfin air dates and TMDb
 * first-air dates are date-only values (UTC midnights), so the date part is the
 * day the source means. "Today" and week starts use the device's local day,
 * which is what a viewer sees on a wall clock.
 */

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** The device's local day, e.g. `2026-11-29`. */
export function localDay(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function utcNoon(day: string): Date {
  return new Date(`${day}T12:00:00Z`)
}

/** Add days without letting a DST change shift the result. */
export function addDays(day: string, delta: number): string {
  const date = utcNoon(day)
  date.setUTCDate(date.getUTCDate() + delta)
  return date.toISOString().slice(0, 10)
}

export function compareDays(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Inclusive range. */
export function dayRange(from: string, to: string): string[] {
  const days: string[] = []
  let cursor = from
  // A generous cap keeps a malformed request from looping forever.
  for (let index = 0; index < 400 && compareDays(cursor, to) <= 0; index += 1) {
    days.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return days
}

export function startOfWeek(day: string, weekStart: CalendarWeekStart = 'monday'): string {
  const date = utcNoon(day)
  const weekday = date.getUTCDay() // 0 = Sunday
  const offset = weekStart === 'sunday' ? weekday : (weekday + 6) % 7
  return addDays(day, -offset)
}

export function weekDays(
  day: string,
  weekStart: CalendarWeekStart = 'monday',
  count = 7
): string[] {
  const start = startOfWeek(day, weekStart)
  return Array.from({ length: count }, (_, index) => addDays(start, index))
}

/**
 * The date portion of a source value. A full instant (`2026-12-01T00:00:00Z`)
 * keeps its UTC date because that is the air date the server stores.
 */
export function sourceDay(value: string | null | undefined): string | null {
  if (!value) return null
  const day = value.slice(0, 10)
  return isDay(day) ? day : null
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Jellyfin air dates are UTC midnights, so format the UTC day, not the local one. */
export function shortDate(value: string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return null
  return `${date.getUTCDate()} ${SHORT_MONTHS[date.getUTCMonth()]}`
}

export function weekdayIndex(day: string, weekStart: CalendarWeekStart = 'monday'): number {
  const weekday = utcNoon(day).getUTCDay()
  return weekStart === 'sunday' ? weekday : (weekday + 6) % 7
}

/** `2026-11` for a day. */
export function monthKey(day: string): string {
  return day.slice(0, 7)
}

export function monthStart(key: string): string {
  return `${key}-01`
}

export function monthEnd(key: string): string {
  const [year, month] = key.split('-').map(Number)
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${key}-${String(last).padStart(2, '0')}`
}

export function addMonths(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 + delta, 1, 12))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthKeysBetween(from: string, to: string): string[] {
  const keys: string[] = []
  const last = monthKey(to)
  let key = monthKey(from)
  for (let index = 0; index < 60; index += 1) {
    keys.push(key)
    if (key === last) break
    key = addMonths(key, 1)
  }
  return keys
}

/**
 * Cells for a month grid, starting on the week that contains the 1st. `null`
 * marks a leading or trailing blank, so the caller never has to do date math.
 */
export function monthGrid(month: string, weekStart: CalendarWeekStart = 'monday'): (string | null)[] {
  const start = monthStart(month)
  const end = monthEnd(month)
  const lead = startOfWeek(start, weekStart)
  const days = Number(end.slice(8))
  const rows = Math.ceil((weekdayIndex(start, weekStart) + days) / 7)
  const cells: (string | null)[] = []
  let cursor = lead
  for (let index = 0; index < rows * 7; index += 1) {
    cells.push(cursor >= start && cursor <= end ? cursor : null)
    cursor = addDays(cursor, 1)
  }
  return cells
}
