import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '@shared/calendar'
import { mergeCalendarEvents, type SeriesRef } from './merge'

function library(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'jellyfin:e1',
    unit: 'episode',
    title: 'Ashfall',
    seriesId: 'series-1',
    image: null,
    poster: null,
    day: '2026-12-02',
    status: 'available',
    sources: ['library'],
    season: 1,
    episode: 1,
    ...overrides
  }
}

function premiere(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'tmdb:9001',
    unit: 'series',
    title: 'The Far Shore',
    image: null,
    poster: null,
    day: '2026-12-03',
    status: 'outside',
    sources: ['tmdb'],
    season: 1,
    episode: 1,
    isPremiere: true,
    ...overrides
  }
}

const series: SeriesRef[] = [
  { id: 'series-1', name: 'Ashfall', tmdb: '9001', tvdb: '111', imdb: 'tt1' }
]

describe('calendar merge', () => {
  it('merges the same premiere from two sources into one event', () => {
    const merged = mergeCalendarEvents(
      [],
      [
        premiere({ ids: { tmdb: '9001' }, sources: ['tvmaze'], day: '2026-12-03' }),
        premiere({ ids: { tmdb: '9001' }, sources: ['tmdb'], day: '2026-12-04' })
      ],
      [],
      '2026-11-30'
    )
    expect(merged).toHaveLength(1)
    expect(merged[0].sources.sort()).toEqual(['tmdb', 'tvmaze'])
    expect(merged[0].day).toBe('2026-12-03')
  })

  it('binds a premiere to a library series and keeps the library date', () => {
    const merged = mergeCalendarEvents(
      [library()],
      [premiere({ ids: { tmdb: '9001' }, day: '2026-12-09' })],
      series,
      '2026-11-30'
    )
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({
      seriesId: 'series-1',
      status: 'available',
      day: '2026-12-02'
    })
  })

  it('merges a TVmaze premiere with a TMDb premiere that share only a title', () => {
    const merged = mergeCalendarEvents(
      [],
      [
        premiere({ id: 'tvmaze:1', sources: ['tvmaze'], ids: { tvdb: '1' }, day: '2026-12-01' }),
        premiere({ id: 'tmdb:1', sources: ['tmdb'], ids: { tmdb: '1' }, day: '2026-12-02' })
      ],
      [],
      '2026-11-30'
    )
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ day: '2026-12-01', sources: ['tvmaze', 'tmdb'] })
  })

  it('keeps same-title premieres with conflicting ids separate', () => {
    const merged = mergeCalendarEvents(
      [],
      [
        premiere({ id: 'tmdb:1', sources: ['tmdb'], ids: { tmdb: '1' } }),
        premiere({ id: 'tmdb:2', sources: ['tmdb'], ids: { tmdb: '2' } })
      ],
      [],
      '2026-11-30'
    )
    expect(merged).toHaveLength(2)
  })

  it('keeps a future premiere upcoming when only the series is in the library', () => {
    const merged = mergeCalendarEvents(
      [library({ itemId: undefined })],
      [premiere({ ids: { tmdb: '9001' }, day: '2026-12-09', season: 1, episode: 2 })],
      series,
      '2026-11-30'
    )
    expect(merged.find((event) => event.episode === 2)).toMatchObject({
      seriesId: 'series-1',
      status: 'upcoming',
      day: '2026-12-09'
    })
  })

  it('keeps shows with conflicting ids separate', () => {
    const merged = mergeCalendarEvents(
      [],
      [
        premiere({ ids: { tmdb: '1' }, title: 'Same Name' }),
        premiere({ ids: { tmdb: '2' }, title: 'Same Name' })
      ],
      [],
      '2026-11-30'
    )
    expect(merged).toHaveLength(2)
  })

  it('marks future and past external premieres', () => {
    const merged = mergeCalendarEvents(
      [],
      [
        premiere({ id: 'tmdb:1', ids: { tmdb: '1' }, day: '2026-12-10' }),
        premiere({ id: 'tmdb:2', ids: { tmdb: '2' }, title: 'Old', day: '2026-11-20' })
      ],
      [],
      '2026-11-30'
    )
    expect(merged.find((event) => event.id === 'tmdb:1')?.status).toBe('upcoming')
    expect(merged.find((event) => event.id === 'tmdb:2')?.status).toBe('outside')
  })

  it('does not merge different episodes of the same show', () => {
    const merged = mergeCalendarEvents(
      [library({ episode: 1 }), library({ id: 'jellyfin:e2', episode: 2, day: '2026-12-03' })],
      [],
      series,
      '2026-11-30'
    )
    expect(merged).toHaveLength(2)
  })
})
