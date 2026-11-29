import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { StoppedItem } from '@shared/types'

const WATCHING_VERSION = 1
const MAX_STOPPED = 500

interface StoredWatching {
  version: number
  accounts: Record<string, StoppedItem[]>
}

function normalizeStopped(value: unknown): StoppedItem[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const stopped: StoppedItem[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const { id, kind, title, stoppedAt } = item as Partial<StoppedItem>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    const when = typeof stoppedAt === 'number' && Number.isFinite(stoppedAt) ? stoppedAt : 0
    stopped.push({
      id,
      // Files written before movies were stoppable only held series.
      kind: kind === 'movie' ? 'movie' : 'series',
      title: typeof title === 'string' && title.trim() ? title.trim() : 'TV series',
      stoppedAt: when
    })
  }
  stopped.sort((a, b) => b.stoppedAt - a.stoppedAt)
  return stopped.slice(0, MAX_STOPPED)
}

/**
 * Series and movies the viewer has explicitly stopped watching. Jellyfin has
 * no "dropped" flag and marking episodes watched would destroy real history,
 * so this stays local, scoped to the server and user, and only filters shelves.
 */
export class WatchingStore {
  private loaded: StoredWatching | null = null

  constructor(private readonly directory: () => string) {}

  private path(): string {
    return join(this.directory(), 'watching.json')
  }

  private read(): StoredWatching {
    if (this.loaded) return this.loaded
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as Partial<StoredWatching>
      if (
        parsed &&
        parsed.version === WATCHING_VERSION &&
        parsed.accounts &&
        typeof parsed.accounts === 'object'
      ) {
        const accounts: Record<string, StoppedItem[]> = {}
        for (const [scope, list] of Object.entries(parsed.accounts)) {
          accounts[scope] = normalizeStopped(list)
        }
        this.loaded = { version: WATCHING_VERSION, accounts }
        return this.loaded
      }
    } catch {
      // Fall through to an empty file.
    }
    this.loaded = { version: WATCHING_VERSION, accounts: {} }
    return this.loaded
  }

  list(scope: string): StoppedItem[] {
    return (this.read().accounts[scope] ?? []).map((entry) => ({ ...entry }))
  }

  ids(scope: string): Set<string> {
    return new Set((this.read().accounts[scope] ?? []).map((entry) => entry.id))
  }

  isStopped(scope: string, id: string): boolean {
    return (this.read().accounts[scope] ?? []).some((entry) => entry.id === id)
  }

  stop(scope: string, item: { id: string; kind: StoppedItem['kind']; title: string }): void {
    const store = this.read()
    const current = (store.accounts[scope] ?? []).filter((entry) => entry.id !== item.id)
    const stoppedAt = Date.now()
    const title = item.title.trim() || (item.kind === 'movie' ? 'Movie' : 'TV series')
    store.accounts[scope] = [
      { id: item.id, kind: item.kind, title, stoppedAt },
      ...current
    ].slice(0, MAX_STOPPED)
    this.write()
  }

  resume(scope: string, id: string): void {
    const store = this.read()
    const current = store.accounts[scope] ?? []
    const next = current.filter((entry) => entry.id !== id)
    if (next.length === current.length) return
    if (next.length) store.accounts[scope] = next
    else delete store.accounts[scope]
    this.write()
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
      // The list is a preference; keep the in-memory copy.
    }
  }
}
