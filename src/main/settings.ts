import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Settings } from '@shared/types'
import { defaultCalendarSettings, normalizeCalendarSettings } from '@shared/calendar'
import {
  DEFAULT_HOME_ORDER,
  defaultWatchingSort,
  normalizeHomeRowShapes,
  normalizeHdrMode,
  normalizeHiddenRows,
  normalizeHideWatchedRows,
  normalizeHomeOrder,
  normalizeLanguagePreferences,
  normalizePlayerEngine,
  normalizeSubtitlePreferences,
  normalizeWatchingSort
} from '@shared/settings'

type StoredSettings = Partial<Settings> & {
  preferredAudioLanguage?: unknown
  preferredSubtitleLanguage?: unknown
  hdrEnabled?: unknown
}

const DEFAULTS: Settings = {
  maxBitrate: 120_000_000,
  autoplayNext: true,
  preferredAudioLanguages: [],
  preferredSubtitleLanguages: [],
  homeOrder: [...DEFAULT_HOME_ORDER],
  hiddenHomeRows: [],
  hideWatchedRows: [],
  homeRowShapes: {},
  watchingSort: defaultWatchingSort(),
  railLibraries: null,
  hdrMode: 'auto',
  playerEngine: 'web',
  calendar: defaultCalendarSettings()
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
      const raw = JSON.parse(readFileSync(this.path(), 'utf8')) as StoredSettings
      this.cached = {
        maxBitrate:
          typeof raw.maxBitrate === 'number' && raw.maxBitrate > 0
            ? raw.maxBitrate
            : DEFAULTS.maxBitrate,
        autoplayNext:
          typeof raw.autoplayNext === 'boolean' ? raw.autoplayNext : DEFAULTS.autoplayNext,
        preferredAudioLanguages: normalizeLanguagePreferences(
          raw.preferredAudioLanguages,
          raw.preferredAudioLanguage
        ),
        preferredSubtitleLanguages: normalizeSubtitlePreferences(
          raw.preferredSubtitleLanguages,
          raw.preferredSubtitleLanguage
        ),
        homeOrder: normalizeHomeOrder(raw.homeOrder),
        hiddenHomeRows: normalizeHiddenRows(raw.hiddenHomeRows),
        hideWatchedRows: normalizeHideWatchedRows(raw.hideWatchedRows),
        homeRowShapes: normalizeHomeRowShapes(raw.homeRowShapes),
        watchingSort: normalizeWatchingSort(raw.watchingSort),
        railLibraries: Array.isArray(raw.railLibraries)
          ? raw.railLibraries.filter((id): id is string => typeof id === 'string')
          : raw.railLibraries === null
            ? null
            : null,
        hdrMode: normalizeHdrMode(raw.hdrMode, raw.hdrEnabled),
        playerEngine: normalizePlayerEngine(raw.playerEngine),
        calendar: normalizeCalendarSettings(raw.calendar)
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
    merged.hideWatchedRows = normalizeHideWatchedRows(merged.hideWatchedRows)
    merged.homeRowShapes = normalizeHomeRowShapes(merged.homeRowShapes)
    merged.watchingSort = normalizeWatchingSort(merged.watchingSort)
    merged.hdrMode = normalizeHdrMode(merged.hdrMode)
    merged.playerEngine = normalizePlayerEngine(merged.playerEngine)
    merged.calendar = normalizeCalendarSettings(merged.calendar)
    merged.preferredAudioLanguages = normalizeLanguagePreferences(merged.preferredAudioLanguages)
    merged.preferredSubtitleLanguages = normalizeSubtitlePreferences(
      merged.preferredSubtitleLanguages
    )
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
