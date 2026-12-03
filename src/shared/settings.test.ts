import { describe, expect, it } from 'vitest'
import {
  BITRATE_OPTIONS,
  DEFAULT_HOME_ORDER,
  DEFAULT_WATCHING_SORT,
  UNLIMITED_BITRATE,
  activeWatchingSort,
  defaultSettings,
  normalizeHiddenRows,
  normalizeHideWatchedRows,
  normalizeHdrMode,
  normalizeHomeOrder,
  normalizeHomeRowShapes,
  jellyfinLanguageCode,
  normalizeLanguagePreferences,
  normalizePlayerEngine,
  normalizeSettings,
  normalizeSubtitlePreferences,
  normalizeWatchingSort
} from './settings'

describe('home row order', () => {
  it('default order includes the series shelf and the recently added episodes shelf', () => {
    expect(DEFAULT_HOME_ORDER).toContain('watching')
    expect(DEFAULT_HOME_ORDER).toContain('latest-episodes')
  })
  it('default order includes the upcoming episodes shelf', () => {
    expect(DEFAULT_HOME_ORDER).toContain('upcoming')
  })
  it('keeps a known custom order', () => {
    const order = [
      'favourites',
      'media',
      'continue',
      'watching',
      'nextup',
      'upcoming',
      'latest-episodes',
      'latest-movies'
    ]
    expect(normalizeHomeOrder(order)).toEqual(order)
  })

  it('ignores unknown ids and inserts new shelves next to their default neighbour', () => {
    expect(normalizeHomeOrder(['media', 'bogus'])).toEqual([
      'continue',
      'watching',
      'nextup',
      'upcoming',
      'media',
      'latest-movies',
      'latest-episodes',
      'favourites'
    ])
  })

  it('falls back to the default for malformed values', () => {
    expect(normalizeHomeOrder(null)).toEqual([...DEFAULT_HOME_ORDER])
    expect(normalizeHomeOrder('nope')).toEqual([...DEFAULT_HOME_ORDER])
  })

  it('keeps only known, unique hidden ids', () => {
    expect(normalizeHiddenRows(['continue', 'bogus', 'continue'])).toEqual(['continue'])
    expect(normalizeHiddenRows(null)).toEqual([])
  })

  it('keeps watched filters to known shelves', () => {
    expect(normalizeHideWatchedRows(['favourites', 'bogus', 'favourites'])).toEqual(['favourites'])
    expect(normalizeHideWatchedRows(null)).toEqual([])
  })

  it('keeps only known non-media row shapes', () => {
    expect(
      normalizeHomeRowShapes({
        continue: 'poster',
        'latest-movies': 'landscape',
        media: 'poster',
        bogus: 'poster',
        favourites: 'wide'
      })
    ).toEqual({ continue: 'poster', 'latest-movies': 'landscape' })
    expect(normalizeHomeRowShapes(null)).toEqual({})
  })
})

describe('quality options', () => {
  it('offers 120 Mbps and a no-limit value', () => {
    expect(BITRATE_OPTIONS.map((option) => option.label)).toContain('120 Mbps')
    expect(BITRATE_OPTIONS.at(-1)).toEqual({ value: UNLIMITED_BITRATE, label: 'No limit' })
  })
})

describe('Your shows sort rules', () => {
  it('defaults to ready-now, then last watched, with the extra rules off', () => {
    expect(activeWatchingSort(undefined)).toEqual(['pending', 'lastPlayed'])
    expect(DEFAULT_WATCHING_SORT).toEqual([
      { rule: 'pending', enabled: true },
      { rule: 'lastPlayed', enabled: true },
      { rule: 'inProgress', enabled: false },
      { rule: 'airDate', enabled: false },
      { rule: 'title', enabled: false }
    ])
  })

  it('preserves precedence and enabled flags', () => {
    const value = [
      { rule: 'lastPlayed', enabled: true },
      { rule: 'pending', enabled: false },
      { rule: 'inProgress', enabled: true }
    ]
    expect(normalizeWatchingSort(value)).toEqual([
      { rule: 'lastPlayed', enabled: true },
      { rule: 'pending', enabled: false },
      { rule: 'inProgress', enabled: true },
      { rule: 'airDate', enabled: false },
      { rule: 'title', enabled: false }
    ])
    expect(activeWatchingSort(value)).toEqual(['lastPlayed', 'inProgress'])
  })

  it('drops unknown and duplicate rules, then appends new ones disabled', () => {
    expect(
      normalizeWatchingSort([
        { rule: 'title', enabled: true },
        { rule: 'bogus', enabled: true },
        { rule: 'title', enabled: false }
      ])
    ).toEqual([
      { rule: 'title', enabled: true },
      { rule: 'pending', enabled: false },
      { rule: 'lastPlayed', enabled: false },
      { rule: 'inProgress', enabled: false },
      { rule: 'airDate', enabled: false }
    ])
  })

  it('accepts the simple rule-id form and ignores an empty value', () => {
    expect(activeWatchingSort(['lastPlayed', 'title'])).toEqual(['lastPlayed', 'title'])
    expect(activeWatchingSort([])).toEqual(['pending', 'lastPlayed'])
    expect(activeWatchingSort('nope')).toEqual(['pending', 'lastPlayed'])
  })
})

describe('HDR mode', () => {
  it('keeps explicit modes and migrates the old boolean', () => {
    expect(normalizeHdrMode('auto')).toBe('auto')
    expect(normalizeHdrMode('force')).toBe('force')
    expect(normalizeHdrMode('off')).toBe('off')
    expect(normalizeHdrMode(undefined, false)).toBe('off')
    expect(normalizeHdrMode(undefined, true)).toBe('auto')
    expect(normalizeHdrMode('nope', false)).toBe('off')
  })
})

describe('player engine', () => {
  it('defaults to the Web player and accepts mpv', () => {
    expect(normalizePlayerEngine('mpv')).toBe('mpv')
    expect(normalizePlayerEngine('web')).toBe('web')
    expect(normalizePlayerEngine('nope')).toBe('web')
    expect(normalizePlayerEngine(undefined)).toBe('web')
  })
})

describe('stored settings', () => {
  it('fills every field for a new install', () => {
    const settings = defaultSettings()
    expect(settings.maxBitrate).toBe(120_000_000)
    expect(settings.autoplayNext).toBe(true)
    expect(settings.homeOrder).toEqual([...DEFAULT_HOME_ORDER])
    expect(settings.railLibraries).toBeNull()
    expect(settings.calendar.hiddenNetworks).toEqual([])
  })

  it('migrates the old single language and HDR fields', () => {
    const settings = normalizeSettings({
      preferredAudioLanguage: 'spa',
      preferredSubtitleLanguage: 'eng',
      hdrEnabled: false
    })
    expect(settings.preferredAudioLanguages).toEqual(['es'])
    expect(settings.preferredSubtitleLanguages).toEqual([{ language: 'en', show: true }])
    expect(settings.hdrMode).toBe('off')
  })

  it('falls back for malformed data without throwing', () => {
    expect(() => normalizeSettings('nope')).not.toThrow()
    const settings = normalizeSettings({
      maxBitrate: 1,
      homeOrder: 'nope',
      railLibraries: 'all',
      calendar: []
    })
    expect(settings.maxBitrate).toBe(120_000_000)
    expect(settings.homeOrder).toEqual([...DEFAULT_HOME_ORDER])
    expect(settings.railLibraries).toBeNull()
    expect(settings.calendar.hiddenNetworks).toEqual([])
  })
})

describe('language preferences', () => {
  it('normalizes, deduplicates and preserves precedence', () => {
    expect(normalizeLanguagePreferences(['Spanish', 'eng', 'es', 'bogus', 'fr'])).toEqual([
      'es',
      'en',
      'fr'
    ])
  })

  it('migrates the old single audio language', () => {
    expect(normalizeLanguagePreferences(undefined, 'spa')).toEqual(['es'])
    expect(normalizeLanguagePreferences(null, 'English')).toEqual(['en'])
  })

  it('keeps the per-language subtitle default flag', () => {
    expect(
      normalizeSubtitlePreferences([
        { language: 'spa', show: false },
        { language: 'eng', show: true }
      ])
    ).toEqual([
      { language: 'es', show: false },
      { language: 'en', show: true }
    ])
  })

  it('treats a plain subtitle code as enabled and deduplicates later entries', () => {
    expect(normalizeSubtitlePreferences(['spa', 'es', 'eng'])).toEqual([
      { language: 'es', show: true },
      { language: 'en', show: true }
    ])
  })

  it('migrates the old single subtitle language', () => {
    expect(normalizeSubtitlePreferences(undefined, 'spa')).toEqual([
      { language: 'es', show: true }
    ])
  })
})

describe('remote subtitle language codes', () => {
  it('maps Settings codes to the three-letter form Jellyfin expects', () => {
    expect(jellyfinLanguageCode('en')).toBe('eng')
    expect(jellyfinLanguageCode('es-ES')).toBe('spa')
    expect(jellyfinLanguageCode('fra')).toBe('fra')
    expect(jellyfinLanguageCode('unknown value')).toBe('eng')
  })
})
