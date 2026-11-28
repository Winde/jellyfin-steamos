import { describe, expect, it } from 'vitest'
import {
  BITRATE_OPTIONS,
  DEFAULT_HOME_ORDER,
  UNLIMITED_BITRATE,
  normalizeHiddenRows,
  normalizeHideWatchedRows,
  normalizeHdrMode,
  normalizeHomeOrder,
  normalizeHomeRowShapes,
  normalizeLanguagePreferences,
  normalizePlayerEngine,
  normalizeSubtitlePreferences
} from './settings'

describe('home row order', () => {
  it('default order includes the recently added episodes shelf', () => {
    expect(DEFAULT_HOME_ORDER).toContain('latest-episodes')
  })
  it('keeps a known custom order', () => {
    const order = ['favourites', 'media', 'continue', 'nextup', 'latest-episodes', 'latest-movies']
    expect(normalizeHomeOrder(order)).toEqual(order)
  })

  it('ignores unknown ids and inserts new shelves next to their default neighbour', () => {
    expect(normalizeHomeOrder(['media', 'bogus'])).toEqual([
      'continue',
      'nextup',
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
