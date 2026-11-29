import { describe, expect, it } from 'vitest'
import type { BaseItem } from './types'
import { isUpcomingEpisode, minutesOf, progressOf, toCard } from './map'

const movie: BaseItem = {
  Id: 'abc',
  Name: 'A Movie',
  Type: 'Movie',
  RunTimeTicks: 72_000_000_000,
  ProductionYear: 2024,
  OfficialRating: 'PG-13',
  ImageTags: { Primary: 'tag-primary' },
  BackdropImageTags: ['tag-backdrop'],
  UserData: {
    PlaybackPositionTicks: 36_000_000_000,
    IsFavorite: true,
    Played: false
  }
}

describe('item mapping', () => {
  it('maps a movie to a poster card with progress', () => {
    const card = toCard('http://media.local:8096', movie)
    expect(card.kind).toBe('movie')
    expect(card.shape).toBe('poster')
    expect(card.title).toBe('A Movie')
    expect(card.progress).toBeCloseTo(0.5)
    expect(card.watched).toBe(false)
    expect(card.image).toContain('/Items/abc/Images/Primary')
    expect(card.image).toContain('tag-primary')
    expect(card.minutes).toBe(120)
  })

  it('maps an episode to a landscape card with its series label', () => {
    const card = toCard('http://media.local:8096', {
      Id: 'ep',
      Name: 'Pilot',
      Type: 'Episode',
      SeriesName: 'A Series',
      ParentIndexNumber: 1,
      IndexNumber: 2,
      ImageTags: { Primary: 'ep-tag' },
      ParentThumbItemId: 'series',
      ParentThumbImageTag: 'series-thumb',
      UserData: { Played: true }
    })
    expect(card.shape).toBe('landscape')
    expect(card.subtitle).toBe('A Series · S1E02')
    expect(card.image).toContain('/Items/ep/Images/Primary')
    expect(card.image).toContain('tag=ep-tag')
    expect(card.image).not.toContain('series-thumb')
    expect(card.watched).toBe(true)
  })

  it('marks a virtual episode as unavailable and keeps its air date', () => {
    const card = toCard('http://media.local:8096', {
      Id: 'ep-missing',
      Name: 'The Hollow',
      Type: 'Episode',
      SeriesName: 'A Series',
      ParentIndexNumber: 1,
      IndexNumber: 7,
      LocationType: 'Virtual',
      PremiereDate: '2026-11-20T00:00:00.000Z'
    })
    expect(card.available).toBe(false)
    expect(card.premiereDate).toBe('2026-11-20T00:00:00.000Z')
  })

  it('falls back to the parent thumb only when the episode has no still', () => {
    const card = toCard('http://media.local:8096', {
      Id: 'ep',
      Name: 'Pilot',
      Type: 'Episode',
      ParentThumbItemId: 'series',
      ParentThumbImageTag: 'series-thumb'
    })
    expect(card.image).toContain('/Items/series/Images/Thumb')
    expect(card.image).toContain('tag=series-thumb')
  })

  it('uses a movie backdrop for a landscape movie card', () => {
    const card = toCard('http://media.local:8096', movie, 'landscape')
    expect(card.image).toContain('/Items/abc/Images/Backdrop')
    expect(card.image).toContain('tag=tag-backdrop')
  })

  it('uses the series poster for a poster-shaped episode', () => {
    const card = toCard('http://media.local:8096', {
      Id: 'ep',
      Name: 'Pilot',
      Type: 'Episode',
      SeriesId: 'series',
      SeriesPrimaryImageTag: 'series-poster',
      ImageTags: { Primary: 'ep-still' }
    }, 'poster')
    expect(card.image).toContain('/Items/series/Images/Primary')
    expect(card.image).toContain('tag=series-poster')
  })

  it('computes runtime and progress from ticks', () => {
    expect(minutesOf(movie)).toBe(120)
    expect(progressOf(movie)).toBeCloseTo(0.5)
    expect(
      progressOf({ UserData: { PlayedPercentage: 33.7 } })
    ).toBeCloseTo(0.337)
  })

  it('treats only unaired virtual episodes as upcoming', () => {
    const future = '2099-12-05T00:00:00.000Z'
    const past = '2000-01-01T00:00:00.000Z'
    expect(isUpcomingEpisode({ Type: 'Episode', LocationType: 'Virtual', PremiereDate: future })).toBe(true)
    // A file we already have is never upcoming, even with a future date.
    expect(isUpcomingEpisode({ Type: 'Episode', LocationType: 'FileSystem', PremiereDate: future })).toBe(false)
    // A virtual item that already aired is missing, not upcoming.
    expect(isUpcomingEpisode({ Type: 'Episode', LocationType: 'Virtual', PremiereDate: past })).toBe(false)
    expect(isUpcomingEpisode({ Type: 'Episode', LocationType: 'Virtual' })).toBe(false)
  })
})
