import { describe, expect, it } from 'vitest'
import { defaultCalendarSettings, normalizeCalendarSettings } from './calendar'

describe('calendar settings', () => {
  it('starts with new series off the Home shelf', () => {
    expect(defaultCalendarSettings().homePremieres).toBe(false)
  })

  it('migrates the old unit field to view', () => {
    expect(normalizeCalendarSettings({ unit: 'series' }).view).toBe('premieres')
    expect(normalizeCalendarSettings({ unit: 'episode' }).view).toBe('all')
  })

  it('prefers the current view over the legacy unit field', () => {
    expect(normalizeCalendarSettings({ view: 'movies', unit: 'series' }).view).toBe('movies')
  })

  it('accepts the movies view', () => {
    expect(normalizeCalendarSettings({ view: 'movies' }).view).toBe('movies')
  })

  it('migrates old TMDb network ids to names', () => {
    expect(normalizeCalendarSettings({ networks: ['2739', '213'] }).networks).toEqual([
      'Disney+',
      'Netflix'
    ])
    expect(normalizeCalendarSettings({ networks: ['Hulu', 'hulu'] }).networks).toEqual(['Hulu'])
  })

  it('keeps an explicit Home premiere choice', () => {
    expect(normalizeCalendarSettings({ homePremieres: true }).homePremieres).toBe(true)
    expect(normalizeCalendarSettings({ homePremieres: false }).homePremieres).toBe(false)
  })

  it('drops malformed values', () => {
    const settings = normalizeCalendarSettings({
      enabled: 'yes',
      view: 'nope',
      weekStart: 'friday',
      networks: ['213', 'bogus'],
      statuses: ['available', 'nope'],
      homePremieres: 'yes'
    })
    expect(settings.enabled).toBe(true)
    expect(settings.view).toBe('all')
    expect(settings.weekStart).toBe('monday')
    expect(settings.networks).toEqual(['Netflix', 'bogus'])
    expect(settings.statuses).toEqual(['available'])
    expect(settings.homePremieres).toBe(false)
  })
})
