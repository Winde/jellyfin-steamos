import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './calendar'
import { compareCalendarEvents, defaultCalendarSettings, normalizeCalendarSettings } from './calendar'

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

  it('keeps hidden network names unique and trimmed', () => {
    const settings = normalizeCalendarSettings({
      hiddenNetworks: ['Hulu', 'hulu', ' Hulu ']
    })
    expect(settings.hiddenNetworks).toEqual(['Hulu'])
    expect(normalizeCalendarSettings({ hiddenNetworks: [] }).hiddenNetworks).toEqual([])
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
      hiddenNetworks: ['Netflix', 'netflix', 'bogus'],
      statuses: ['available', 'nope'],
      homePremieres: 'yes'
    })
    expect(settings.enabled).toBe(true)
    expect(settings.view).toBe('all')
    expect(settings.weekStart).toBe('monday')
    expect(settings.hiddenNetworks).toEqual(['Netflix', 'bogus'])
    expect(settings.statuses).toEqual(['available'])
    expect(settings.homePremieres).toBe(false)
  })
})

function event(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'event',
    unit: 'movie',
    title: 'Title',
    image: null,
    poster: null,
    day: '2026-12-02',
    status: 'upcoming',
    sources: ['tmdb'],
    ...overrides
  }
}

describe('calendar release order', () => {
  it('puts the most popular release first on a day', () => {
    const ordered = [
      event({ title: 'In a Holidaze', importance: 2.2 }),
      event({ title: 'LA BOLA NEGRA', importance: 48.7 }),
      event({ title: 'The Man with the Bag', importance: 13.9 })
    ]
      .sort(compareCalendarEvents)
      .map((item) => item.title)
    expect(ordered).toEqual(['LA BOLA NEGRA', 'The Man with the Bag', 'In a Holidaze'])
  })

  it('keeps followed titles first and the library ahead of outside releases', () => {
    const followed = [
      event({ title: 'Zeta' }),
      event({ title: 'Alpha', interested: true })
    ].sort(compareCalendarEvents)
    expect(followed[0].title).toBe('Alpha')

    const library = [
      event({ title: 'Zeta', importance: 100 }),
      event({
        title: 'Alpha',
        sources: ['library'],
        status: 'available',
        importance: 0
      })
    ].sort(compareCalendarEvents)
    expect(library[0].title).toBe('Alpha')
  })

  it('falls back to status, then title, and always keeps days in order', () => {
    const sameDay = [
      event({ title: 'Zeta', status: 'outside' }),
      event({ title: 'Beta', status: 'upcoming' }),
      event({ title: 'Alpha', status: 'upcoming' })
    ].sort(compareCalendarEvents)
    expect(sameDay.map((item) => item.title)).toEqual(['Alpha', 'Beta', 'Zeta'])

    const days = [
      event({ day: '2026-12-03', title: 'Zeta' }),
      event({ day: '2026-12-02', title: 'Alpha' })
    ].sort(compareCalendarEvents)
    expect(days.map((item) => item.day)).toEqual(['2026-12-02', '2026-12-03'])
  })
})
