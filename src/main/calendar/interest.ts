import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { CalendarInterest } from '@shared/calendar'

const INTEREST_VERSION = 1
const MAX_INTERESTS = 500

interface StoredInterest {
  version: number
  accounts: Record<string, CalendarInterest[]>
}

function normalize(value: unknown): CalendarInterest[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const entries: CalendarInterest[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { id, title, ids } = item as Partial<CalendarInterest>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    const cleanIds: CalendarInterest['ids'] = {}
    if (ids && typeof ids === 'object') {
      for (const key of ['tmdb', 'tvdb', 'imdb', 'tvmaze'] as const) {
        const value = ids[key]
        if (typeof value === 'string' && value) cleanIds[key] = value
      }
    }
    entries.push({
      id,
      title: typeof title === 'string' && title.trim() ? title.trim() : 'TV series',
      ...(Object.keys(cleanIds).length ? { ids: cleanIds } : {})
    })
  }
  return entries.slice(0, MAX_INTERESTS)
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
          accounts[scope] = normalize(entries)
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
        ].slice(0, MAX_INTERESTS)
      : current.filter((item) => item.id !== entry.id)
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
