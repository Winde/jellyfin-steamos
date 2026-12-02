import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Settings } from '@shared/types'
import { defaultSettings, normalizeSettings } from '@shared/settings'

export class SettingsStore {
  private cached: Settings | null = null

  constructor(private readonly directory: () => string = () => app.getPath('userData')) {}

  private path(): string {
    return join(this.directory(), 'settings.json')
  }

  get(): Settings {
    if (this.cached) return this.cached
    try {
      const raw = JSON.parse(readFileSync(this.path(), 'utf8')) as unknown
      this.cached = normalizeSettings(raw)
    } catch {
      this.cached = defaultSettings()
    }
    return this.cached
  }

  set(next: Partial<Settings>): Settings {
    const merged = normalizeSettings({ ...this.get(), ...next })
    this.cached = merged
    try {
      const target = this.path()
      mkdirSync(dirname(target), { recursive: true })
      const temporary = `${target}.tmp`
      writeFileSync(temporary, JSON.stringify(merged, null, 2), { mode: 0o600 })
      renameSync(temporary, target)
    } catch {
      // Settings are a convenience; keep the in-memory value.
    }
    return merged
  }
}
