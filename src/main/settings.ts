import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Settings } from '@shared/types'
import { DEFAULT_HOME_ORDER, normalizeHiddenRows, normalizeHomeOrder } from '@shared/settings'

const DEFAULTS: Settings = {
  maxBitrate: 20_000_000,
  autoplayNext: true,
  preferredAudioLanguage: null,
  preferredSubtitleLanguage: null,
  homeOrder: [...DEFAULT_HOME_ORDER],
  hiddenHomeRows: [],
  railLibraries: null
}

export class SettingsStore {
  private cached: Settings | null = null

  constructor(private readonly directory: () => string = () => app.getPath('userData')) {}

  private path(): string {
    return join(this.directory(), 'settings.json')
  }

  get(): Settings {
    if (this.cached) return this.cached
    try {
      const raw = JSON.parse(readFileSync(this.path(), 'utf8')) as Partial<Settings>
      this.cached = {
        maxBitrate:
          typeof raw.maxBitrate === 'number' && raw.maxBitrate > 0
            ? raw.maxBitrate
            : DEFAULTS.maxBitrate,
        autoplayNext:
          typeof raw.autoplayNext === 'boolean' ? raw.autoplayNext : DEFAULTS.autoplayNext,
        preferredAudioLanguage:
          typeof raw.preferredAudioLanguage === 'string' ? raw.preferredAudioLanguage : null,
        preferredSubtitleLanguage:
          typeof raw.preferredSubtitleLanguage === 'string'
            ? raw.preferredSubtitleLanguage
            : null,
        homeOrder: normalizeHomeOrder(raw.homeOrder),
        hiddenHomeRows: normalizeHiddenRows(raw.hiddenHomeRows),
        railLibraries: Array.isArray(raw.railLibraries)
          ? raw.railLibraries.filter((id): id is string => typeof id === 'string')
          : raw.railLibraries === null
            ? null
            : null
      }
    } catch {
      this.cached = { ...DEFAULTS, homeOrder: [...DEFAULT_HOME_ORDER] }
    }
    return this.cached
  }

  set(next: Partial<Settings>): Settings {
    const merged: Settings = { ...this.get(), ...next }
    merged.homeOrder = normalizeHomeOrder(merged.homeOrder)
    merged.hiddenHomeRows = normalizeHiddenRows(merged.hiddenHomeRows)
    if (merged.railLibraries !== null) {
      merged.railLibraries = Array.isArray(merged.railLibraries)
        ? merged.railLibraries.filter((id) => typeof id === 'string')
        : null
    }
    if (merged.maxBitrate < 1_000_000) merged.maxBitrate = DEFAULTS.maxBitrate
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
