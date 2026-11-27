import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { HomeData, ItemDetail } from '@shared/types'

const HOME_VERSION = 1
const PAGE_VERSION = 1
const PAGE_BUDGET_BYTES = 2 * 1024 * 1024
const PAGE_LIMIT = 60

interface StoredHome {
  version: number
  scope: string
  savedAt: number
  data: HomeData
}

interface StoredPage {
  savedAt: number
  data: ItemDetail
}

interface StoredPages {
  version: number
  scope: string
  savedAt: number
  items: Record<string, StoredPage>
}

function isHomeData(value: unknown): value is HomeData {
  if (!value || typeof value !== 'object') return false
  const data = value as Partial<HomeData>
  return (
    Array.isArray(data.rows) &&
    data.rows.every(
      (row) =>
        row &&
        typeof row.id === 'string' &&
        typeof row.title === 'string' &&
        Array.isArray(row.items)
    )
  )
}

export class HomeStore {
  private loaded: StoredHome | null = null
  private loadedScope: string | null = null

  constructor(private readonly directory: () => string = () => app.getPath('userData')) {}

  private path(): string {
    return join(this.directory(), 'home-cache.json')
  }

  read(scope: string): HomeData | null {
    if (this.loaded && this.loadedScope === scope) return this.loaded.data
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as StoredHome
      if (parsed.version !== HOME_VERSION || parsed.scope !== scope || !isHomeData(parsed.data)) {
        this.clear()
        return null
      }
      this.loaded = parsed
      this.loadedScope = scope
      return parsed.data
    } catch {
      return null
    }
  }

  save(scope: string, data: HomeData): void {
    if (!data.rows.length) return
    this.loaded = { version: HOME_VERSION, scope, savedAt: Date.now(), data }
    this.loadedScope = scope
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

  clear(): void {
    this.loaded = null
    this.loadedScope = null
    try {
      rmSync(this.path(), { force: true })
      rmSync(`${this.path()}.tmp`, { force: true })
    } catch {
      // Best effort.
    }
  }
}

export class PageStore {
  private loaded: StoredPages | null = null
  private loadedScope: string | null = null

  constructor(private readonly directory: () => string = () => app.getPath('userData')) {}

  private path(): string {
    return join(this.directory(), 'page-cache.json')
  }

  private ensure(scope: string): StoredPages {
    if (this.loaded && this.loadedScope === scope) return this.loaded
    try {
      const parsed = JSON.parse(readFileSync(this.path(), 'utf8')) as StoredPages
      if (parsed.version === PAGE_VERSION && parsed.scope === scope && parsed.items) {
        this.loaded = parsed
        this.loadedScope = scope
        return parsed
      }
    } catch {
      // Fall through to an empty slot.
    }
    this.loaded = { version: PAGE_VERSION, scope, savedAt: Date.now(), items: {} }
    this.loadedScope = scope
    return this.loaded
  }

  read(scope: string, id: string): ItemDetail | null {
    return this.ensure(scope).items[id]?.data ?? null
  }

  save(scope: string, id: string, data: ItemDetail): void {
    const store = this.ensure(scope)
    store.items[id] = { savedAt: Date.now(), data }
    this.evict(store)
    this.write(store)
  }

  clear(): void {
    this.loaded = null
    this.loadedScope = null
    try {
      rmSync(this.path(), { force: true })
      rmSync(`${this.path()}.tmp`, { force: true })
    } catch {
      // Best effort.
    }
  }

  private evict(store: StoredPages): void {
    const entries = Object.entries(store.items)
    entries.sort((a, b) => a[1].savedAt - b[1].savedAt)
    while (entries.length > PAGE_LIMIT) {
      const [id] = entries.shift()!
      delete store.items[id]
    }
    let serialized = JSON.stringify(store)
    while (serialized.length > PAGE_BUDGET_BYTES && entries.length > 1) {
      const [id] = entries.shift()!
      delete store.items[id]
      serialized = JSON.stringify(store)
    }
  }

  private write(store: StoredPages): void {
    store.savedAt = Date.now()
    try {
      const target = this.path()
      mkdirSync(dirname(target), { recursive: true })
      const temporary = `${target}.tmp`
      writeFileSync(temporary, JSON.stringify(store), { mode: 0o600 })
      renameSync(temporary, target)
    } catch {
      // The cache is a speed-up, not a requirement.
    }
  }
}
