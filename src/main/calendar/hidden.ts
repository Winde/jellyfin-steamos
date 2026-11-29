import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { CalendarHiddenEntry } from '@shared/calendar'

const HIDDEN_VERSION = 1
const MAX_HIDDEN = 500

interface StoredHidden {
  version: number
  accounts: Record<string, CalendarHiddenEntry[]>
}

function normalizeEntries(value: unknown): CalendarHiddenEntry[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const entries: CalendarHiddenEntry[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { id, title } = item as Partial<CalendarHiddenEntry>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    entries.push({ id, title: typeof title === 'string' && title.trim() ? title.trim() : 'TV series' })
  }
  return entries.slice(0, MAX_HIDDEN)
}

/**
 * Series hidden from the calendar for one account. Local and reversible: it
 * never marks anything watched and does not touch the stopped list.
 */
export class CalendarHiddenStore {
  private loaded: StoredHidden | null = null

  constructor(private readonly directory: () => string) {}

  private path(): string {
    return join(this.directory(), 'calendar-hidden.json')
  }

  private read(): StoredHidden {
    if (this.loaded) return this.loaded
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as Partial<StoredHidden>
      if (
        parsed &&
        parsed.version === HIDDEN_VERSION &&
        parsed.accounts &&
        typeof parsed.accounts === 'object'
      ) {
        const accounts: Record<string, CalendarHiddenEntry[]> = {}
        for (const [scope, entries] of Object.entries(parsed.accounts)) {
          accounts[scope] = normalizeEntries(entries)
        }
        this.loaded = { version: HIDDEN_VERSION, accounts }
        return this.loaded
      }
    } catch {
      // Fall through to an empty file.
    }
    this.loaded = { version: HIDDEN_VERSION, accounts: {} }
    return this.loaded
  }

  list(scope: string): CalendarHiddenEntry[] {
    return (this.read().accounts[scope] ?? []).map((entry) => ({ ...entry }))
  }

  ids(scope: string): Set<string> {
    return new Set((this.read().accounts[scope] ?? []).map((entry) => entry.id))
  }

  hide(scope: string, entry: CalendarHiddenEntry): CalendarHiddenEntry[] {
    const store = this.read()
    const current = (store.accounts[scope] ?? []).filter((item) => item.id !== entry.id)
    store.accounts[scope] = [
      { id: entry.id, title: entry.title.trim() || 'TV series' },
      ...current
    ].slice(0, MAX_HIDDEN)
    this.write()
    return this.list(scope)
  }

  unhide(scope: string, id: string): CalendarHiddenEntry[] {
    const store = this.read()
    const current = store.accounts[scope] ?? []
    const next = current.filter((entry) => entry.id !== id)
    if (next.length !== current.length) {
      if (next.length) store.accounts[scope] = next
      else delete store.accounts[scope]
      this.write()
    }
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
