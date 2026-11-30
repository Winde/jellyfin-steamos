import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '@shared/calendar'
import { groupByShowPerDay } from './group'

function episode(overrides: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'jellyfin:ep',
    unit: 'episode',
    title: 'Ashfall',
    image: null,
    poster: null,
    day: '2026-12-01',
    status: 'available',
    sources: ['library'],
    seriesId: 'series-1',
    season: 1,
    episode: 1,
    ...overrides
  }
}

function movie(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'tmdb:movie:501:2026-12-04',
    showId: 'movie:501',
    ids: { tmdb: '501' },
    unit: 'movie',
    title: 'The Glass Tide',
    subtitle: 'Digital release',
    image: null,
    poster: 'https://example.test/glass.jpg',
    day: '2026-12-04',
    status: 'upcoming',
    sources: ['tmdb'],
    ...overrides
  }
}

describe('per-day show grouping', () => {
  it('collapses two episodes of a show on one day into one card', () => {
    const result = groupByShowPerDay(
      [
        episode({ id: 'e1', episode: 1 }),
        episode({ id: 'e2', episode: 2 })
      ],
      'all'
    )
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      day: '2026-12-01',
      episodeCount: 2,
      subtitle: '2 episodes',
      unit: 'series'
    })
  })

  it('keeps the same show on different days as separate cards', () => {
    const result = groupByShowPerDay(
      [
        episode({ id: 'e1', day: '2026-12-01' }),
        episode({ id: 'e2', day: '2026-12-02', episode: 2 })
      ],
      'all'
    )
    expect(result.map((event) => event.day)).toEqual(['2026-12-01', '2026-12-02'])
  })

  it('shows only later-season starts in the seasons view', () => {
    const result = groupByShowPerDay(
      [
        episode({ id: 's1', season: 1, episode: 1 }),
        episode({ id: 's2e2', season: 2, episode: 2, day: '2026-12-02' }),
        episode({ id: 's2e1', season: 2, episode: 1, day: '2026-12-03' }),
        episode({ id: 's3e1', season: 3, episode: 1, day: '2027-01-05' })
      ],
      'seasons'
    )
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({ subtitle: 'New season 2', day: '2026-12-03' })
    expect(result[1]).toMatchObject({ subtitle: 'New season 3', day: '2027-01-05' })
  })

  it('does not call a source season start new when the library has that season earlier', () => {
    const events = [
      episode({
        id: 'library-5',
        itemId: 'library-5',
        season: 6,
        episode: 5,
        day: '2027-01-20'
      }),
      episode({
        id: 'tvmaze-1',
        unit: 'series',
        sources: ['tvmaze'],
        season: 6,
        episode: 1,
        subtitle: 'New season 6',
        day: '2027-01-21'
      })
    ]
    const all = groupByShowPerDay(events, 'all')
    expect(all).toHaveLength(1)
    expect(all[0].day).toBe('2027-01-20')
    expect(groupByShowPerDay(events, 'seasons')).toHaveLength(0)
  })

  it('keeps a source season start when the library has no earlier episode of that season', () => {
    const events = [
      episode({
        id: 'library-6',
        itemId: 'library-6',
        season: 6,
        episode: 6,
        day: '2027-01-24'
      }),
      episode({
        id: 'tvmaze-1',
        unit: 'series',
        sources: ['tvmaze'],
        season: 6,
        episode: 1,
        subtitle: 'New season 6',
        day: '2027-01-21'
      })
    ]
    const source = groupByShowPerDay(events, 'all').find((event) => event.day === '2027-01-21')
    expect(source).toMatchObject({ subtitle: 'New season 6' })
    expect(groupByShowPerDay(events, 'seasons')).toHaveLength(1)
  })

  it('keeps only series premieres in the premieres view', () => {
    const result = groupByShowPerDay(
      [
        episode({ id: 'p', season: 1, episode: 1, isPremiere: true }),
        episode({ id: 'e2', season: 1, episode: 2 }),
        episode({ id: 's2', season: 2, episode: 1, day: '2027-01-10' })
      ],
      'premieres'
    )
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ subtitle: 'New series', isPremiere: true })
  })

  it('collapses a duplicate premiere from two sources into one card', () => {
    const result = groupByShowPerDay(
      [
        episode({ id: 'a', ids: { tmdb: '9001' }, sources: ['tvmaze'], season: 1, episode: 1 }),
        episode({ id: 'b', ids: { tmdb: '9001' }, sources: ['tmdb'], season: 1, episode: 1, day: '2026-12-02' })
      ],
      'premieres'
    )
    expect(result).toHaveLength(1)
    expect(result[0].day).toBe('2026-12-01')
  })

  it('prefers the strongest status and a watched run', () => {
    const result = groupByShowPerDay(
      [
        episode({ id: 'a', seriesId: 's1', status: 'available', watched: true }),
        episode({ id: 'b', seriesId: 's1', episode: 2, status: 'upcoming', watched: true })
      ],
      'all'
    )
    expect(result[0].status).toBe('available')
    expect(result[0].watched).toBe(true)
  })

  it('excludes specials', () => {
    const result = groupByShowPerDay(
      [episode({ id: 'special', season: 0, episode: 1 })],
      'all'
    )
    expect(result).toHaveLength(0)
  })

  it('keeps movies in the movies view and out of the series views', () => {
    const events = [
      movie({ id: 'movie-a', day: '2026-12-04' }),
      episode({ id: 'episode-a', day: '2026-12-04', episode: 2 })
    ]
    const movies = groupByShowPerDay(events, 'movies')
    expect(movies).toHaveLength(1)
    expect(movies[0]).toMatchObject({
      title: 'The Glass Tide',
      subtitle: 'Digital release',
      unit: 'movie',
      day: '2026-12-04'
    })

    expect(groupByShowPerDay(events, 'premieres')).toHaveLength(0)
    expect(groupByShowPerDay(events, 'seasons')).toHaveLength(0)
    expect(groupByShowPerDay(events, 'all')).toHaveLength(2)
  })

  it('orders same-day releases by importance', () => {
    const result = groupByShowPerDay(
      [
        movie({ id: 'a', showId: 'movie:a', title: 'In a Holidaze', importance: 2.2 }),
        movie({ id: 'b', showId: 'movie:b', title: 'LA BOLA NEGRA', importance: 48.7 }),
        movie({ id: 'c', showId: 'movie:c', title: 'The Man with the Bag', importance: 13.9 })
      ],
      'movies'
    )
    expect(result.map((item) => item.title)).toEqual([
      'LA BOLA NEGRA',
      'The Man with the Bag',
      'In a Holidaze'
    ])
  })

  it('keeps the same film on different days as separate cards', () => {
    const result = groupByShowPerDay(
      [
        movie({ id: 'movie-a', day: '2026-12-04' }),
        movie({ id: 'movie-b', day: '2026-12-05' })
      ],
      'movies'
    )
    expect(result.map((event) => event.day)).toEqual(['2026-12-04', '2026-12-05'])
  })
})
