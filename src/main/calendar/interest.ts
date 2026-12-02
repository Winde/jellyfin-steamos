import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { CalendarInterest } from '@shared/calendar'
import { normalizeCalendarInterests } from '@shared/calendar'

const INTEREST_VERSION = 1

interface StoredInterest {
  version: number
  accounts: Record<string, CalendarInterest[]>
}

/**
 * Shows outside the library the viewer explicitly wants on Home. Local and
 * per account, like the hidden list, and never a server write.
 */
export class CalendarInterestStore {
  private loaded: StoredInterest | null = null

  constructor(private readonly directory: () => string) {}

  private path(): string {
    return join(this.directory(), 'calendar-interest.json')
  }

  private read(): StoredInterest {
    if (this.loaded) return this.loaded
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as Partial<StoredInterest>
      if (
        parsed &&
        parsed.version === INTEREST_VERSION &&
        parsed.accounts &&
        typeof parsed.accounts === 'object'
      ) {
        const accounts: Record<string, CalendarInterest[]> = {}
        for (const [scope, entries] of Object.entries(parsed.accounts)) {
          accounts[scope] = normalizeCalendarInterests(entries)
        }
        this.loaded = { version: INTEREST_VERSION, accounts }
        return this.loaded
      }
    } catch {
      // Fall through to an empty file.
    }
    this.loaded = { version: INTEREST_VERSION, accounts: {} }
    return this.loaded
  }

  list(scope: string): CalendarInterest[] {
    return (this.read().accounts[scope] ?? []).map((entry) => ({ ...entry }))
  }

  set(scope: string, entry: CalendarInterest, on: boolean): CalendarInterest[] {
    const store = this.read()
    const current = store.accounts[scope] ?? []
    const title = entry.title.trim() || 'TV series'
    const next = on
      ? [
          { id: entry.id, title, ...(entry.ids ? { ids: entry.ids } : {}) },
          ...current.filter((item) => item.id !== entry.id)
        ]
      : current.filter((item) => item.id !== entry.id)
    if (next.length) store.accounts[scope] = normalizeCalendarInterests(next)
    else delete store.accounts[scope]
    this.write()
    return this.list(scope)
  }

  /** Restore an imported list for one account, replacing what is there. */
  replace(scope: string, entries: CalendarInterest[]): CalendarInterest[] {
    const store = this.read()
    const next = normalizeCalendarInterests(entries)
    if (next.length) store.accounts[scope] = next
    else delete store.accounts[scope]
    this.write()
    return this.list(scope)
  }

  private write(): void {
    if (!this.loaded) return
    try {
      const target = this.path()
      mkdirSync(dirname(target), { recursive: true })
      const temporary = `${target}.tmp`
      writeFileSync(temporary, JSON.stringify(this.loaded, null, 2), { mode: 0o600 })
      renameSync(temporary, target)
    } catch {
      // A preference; keep the in-memory copy.
    }
  }
}
