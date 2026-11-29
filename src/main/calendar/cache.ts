import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { CalendarEvent, SourceStatus } from '@shared/calendar'

const CACHE_VERSION = 2
const MAX_MONTHS = 12

export interface CalendarMonth {
  events: CalendarEvent[]
  sources: SourceStatus[]
  savedAt: number
}

interface StoredCalendar {
  version: number
  scope: string
  months: Record<string, CalendarMonth>
}

function isEvent(value: unknown): value is CalendarEvent {
  if (!value || typeof value !== 'object') return false
  const event = value as Partial<CalendarEvent>
  return (
    typeof event.id === 'string' &&
    typeof event.title === 'string' &&
    typeof event.day === 'string' &&
    typeof event.status === 'string' &&
    Array.isArray(event.sources)
  )
}

function isStatus(value: unknown): value is SourceStatus {
  if (!value || typeof value !== 'object') return false
  const status = value as Partial<SourceStatus>
  return typeof status.id === 'string' && typeof status.state === 'string'
}

function normalizeMonth(value: unknown): CalendarMonth | null {
  if (!value || typeof value !== 'object') return null
  const month = value as Partial<CalendarMonth>
  if (!Array.isArray(month.events) || !month.events.every(isEvent)) return null
  return {
    events: month.events,
    sources: Array.isArray(month.sources) ? month.sources.filter(isStatus) : [],
    savedAt: typeof month.savedAt === 'number' ? month.savedAt : 0
  }
}

/**
 * Merged calendar data, one entry per month, scoped to one server and user.
 * Months are independent so paging to another month never refetches the
 * current one, and the Home digest can read a month without a screen visit.
 */
export class CalendarStore {
  private loaded: StoredCalendar | null = null

  constructor(private readonly directory: () => string = () => '') {}

  private path(): string {
    return join(this.directory(), 'calendar-cache.json')
  }

  private ensure(scope: string): StoredCalendar {
    if (this.loaded && this.loaded.scope === scope) return this.loaded
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as Partial<StoredCalendar>
      if (parsed.version === CACHE_VERSION && parsed.scope === scope && parsed.months) {
        const months: Record<string, CalendarMonth> = {}
        for (const [key, value] of Object.entries(parsed.months)) {
          const month = normalizeMonth(value)
          if (month) months[key] = month
        }
        this.loaded = { version: CACHE_VERSION, scope, months }
        return this.loaded
      }
    } catch {
      // Fall through to an empty file.
    }
    this.clear()
    this.loaded = { version: CACHE_VERSION, scope, months: {} }
    return this.loaded
  }

  month(scope: string, key: string): CalendarMonth | null {
    return this.ensure(scope).months[key] ?? null
  }

  months(scope: string): Record<string, CalendarMonth> {
    return this.ensure(scope).months
  }

  saveMonth(scope: string, key: string, month: CalendarMonth): void {
    const store = this.ensure(scope)
    store.months[key] = month
    const keys = Object.keys(store.months)
    if (keys.length > MAX_MONTHS) {
      keys
        .sort((a, b) => (store.months[a]?.savedAt ?? 0) - (store.months[b]?.savedAt ?? 0))
        .slice(0, keys.length - MAX_MONTHS)
        .forEach((old) => delete store.months[old])
    }
    this.write()
  }

  clear(): void {
    this.loaded = null
    try {
      rmSync(this.path(), { force: true })
      rmSync(`${this.path()}.tmp`, { force: true })
    } catch {
      // Best effort.
    }
  }

  private write(): void {
    if (!this.loaded) return
    try {
      const target = this.path()
      mkdirSync(dirname(target), { recursive: true })
      const temporary = `${target}.tmp`
      writeFileSync(temporary, JSON.stringify(this.loaded), { mode: 0o600 })
      renameSync(temporary, target)
    } catch {
      // The cache is a speed-up, not a requirement.
    }
  }
}
