import { describe, expect, it } from 'vitest'
import { shortDate } from '@shared/day'
import type { BaseItem } from './types'
import {
  buildWatchingCards,
  filterStopped,
  sortWatchingEntries,
  watchingEntries,
  type WatchingEntry
} from './watching'

const serverUrl = 'http://media.local:8096'
const PLAYED_AT = '2024-03-01T00:00:00.000Z'

function seriesItem(id: string, overrides: Partial<BaseItem> = {}): BaseItem {
  return {
    Id: id,
    Name: `Series ${id}`,
    Type: 'Series',
    ProductionYear: 2024,
    ImageTags: { Primary: `tag-${id}` },
    UserData: { UnplayedItemCount: 4, PlayedPercentage: 40, Played: false },
    ...overrides
  }
}

function episode(seriesId: string, index: number, overrides: Partial<BaseItem> = {}): BaseItem {
  return {
    Id: `ep-${seriesId}-${index}`,
    Name: `Episode ${index}`,
    Type: 'Episode',
    SeriesId: seriesId,
    SeriesName: `Series ${seriesId}`,
    ParentIndexNumber: 1,
    IndexNumber: index,
    PremiereDate: `2024-01-${String(index).padStart(2, '0')}T00:00:00.000Z`,
    LocationType: 'FileSystem',
    ...overrides
  }
}

function played(
  seriesId: string,
  index: number,
  lastPlayed = PLAYED_AT,
  overrides: Partial<BaseItem> = {}
): BaseItem {
  return episode(seriesId, index, {
    UserData: { LastPlayedDate: lastPlayed, Played: true },
    ...overrides
  })
}

function virtual(seriesId: string, index: number, premiere: string): BaseItem {
  return episode(seriesId, index, {
    LocationType: 'Virtual',
    PremiereDate: premiere
  })
}

describe('watchingEntries', () => {
  it('labels a playable next episode and its resume state', () => {
    expect(watchingEntries([episode('a', 3)], [], [])[0]).toMatchObject({
      seriesId: 'a',
      state: 'next',
      title: 'Series a',
      lastPlayedAt: 0,
      label: 'Next: S1E03'
    })
    expect(
      watchingEntries(
        [episode('a', 3, { UserData: { PlaybackPositionTicks: 1_000 } })],
        [],
        []
      )[0].label
    ).toBe('Continue: S1E03')
  })

  it('keeps a fully watched series with an upcoming episode', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString()
    const entries = watchingEntries([], [played('a', 4)], [virtual('a', 5, future)])
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      seriesId: 'a',
      label: `Upcoming: S1E05 - Airs ${shortDate(future)}`
    })
  })

  it('keeps a fully watched series with a missing episode after the last watched', () => {
    const premiere = new Date(Date.now() - 86_400_000).toISOString()
    const entries = watchingEntries([], [played('a', 4)], [virtual('a', 5, premiere)])
    expect(entries[0].label).toBe(`Missing: S1E05 - Air Date ${shortDate(premiere)}`)
  })

  it('ignores virtual episodes at or before the furthest watched episode', () => {
    expect(
      watchingEntries([], [played('a', 5)], [virtual('a', 4, '2024-01-04T00:00:00.000Z')])
    ).toEqual([])
    expect(
      watchingEntries([], [played('a', 5)], [virtual('a', 5, '2024-01-05T00:00:00.000Z')])
    ).toEqual([])
  })

  it('does not include a show the viewer has never started', () => {
    expect(watchingEntries([], [], [virtual('a', 4, '2099-01-04T00:00:00.000Z')])).toEqual([])
  })

  it('uses the furthest watched episode, not the most recent rewatch', () => {
    const entries = watchingEntries(
      [],
      [played('a', 6), played('a', 2, '2024-04-01T00:00:00.000Z')],
      [virtual('a', 3, '2024-01-03T00:00:00.000Z')]
    )
    expect(entries).toEqual([])
  })

  it('prefers the playable next episode over a virtual one after it', () => {
    const entries = watchingEntries(
      [episode('a', 4)],
      [played('a', 3)],
      [virtual('a', 4, '2024-01-04T00:00:00.000Z')]
    )
    expect(entries[0].label).toBe('Next: S1E04')
  })

  it('uses the nearest virtual episode and labels it missing', () => {
    const entries = watchingEntries(
      [],
      [played('a', 3)],
      [
        virtual('a', 5, '2099-01-05T00:00:00.000Z'),
        virtual('a', 4, '2025-01-04T00:00:00.000Z')
      ]
    )
    expect(entries[0].label).toBe('Missing: S1E04 - Air Date 4 Jan')
  })

  it('drops stopped series', () => {
    expect(watchingEntries([episode('a', 3)], [], [], new Set(['a']))).toEqual([])
  })

  it('orders by most recent play', () => {
    const entries = watchingEntries(
      [episode('a', 3), episode('b', 3)],
      [
        played('a', 2, '2024-02-01T00:00:00.000Z'),
        played('b', 2, '2024-03-01T00:00:00.000Z')
      ],
      [],
      new Set(),
      ['lastPlayed']
    )
    expect(entries.map((entry) => entry.seriesId)).toEqual(['b', 'a'])
  })

  it('follows the configured rule precedence', () => {
    const build = (rules: Parameters<typeof watchingEntries>[4]): string[] =>
      watchingEntries(
        [episode('playable', 3)],
        [
          played('playable', 2, '2024-02-01T00:00:00.000Z'),
          played('waiting', 2, '2024-03-01T00:00:00.000Z')
        ],
        [virtual('waiting', 3, '2099-01-03T00:00:00.000Z')],
        new Set(),
        rules
      ).map((entry) => entry.seriesId)

    // Something ready beats a more recently watched show that is only waiting.
    expect(build(['pending', 'lastPlayed'])).toEqual(['playable', 'waiting'])
    expect(build(['lastPlayed', 'pending'])).toEqual(['waiting', 'playable'])
  })

  it('caps the shelf', () => {
    const nextUp = Array.from({ length: 45 }, (_, index) => episode(`s${index}`, 2))
    expect(watchingEntries(nextUp, [], [])).toHaveLength(40)
  })
})

describe('sortWatchingEntries', () => {
  const ready: WatchingEntry = {
    seriesId: 'ready',
    state: 'next',
    title: 'Ready',
    lastPlayedAt: 1,
    nextPremiereAt: 100,
    label: 'Next: S1E01'
  }
  const waiting: WatchingEntry = {
    seriesId: 'waiting',
    state: 'upcoming',
    title: 'Waiting',
    lastPlayedAt: 2,
    nextPremiereAt: 200,
    label: 'Upcoming: S1E01'
  }
  const resuming: WatchingEntry = {
    seriesId: 'resuming',
    state: 'continue',
    title: 'Resuming',
    lastPlayedAt: 3,
    nextPremiereAt: 300,
    label: 'Continue: S1E01'
  }

  it('applies pending, in-progress, last watched, air date and title rules', () => {
    expect(
      sortWatchingEntries([waiting, ready], ['pending', 'lastPlayed']).map((e) => e.seriesId)
    ).toEqual(['ready', 'waiting'])
    expect(
      sortWatchingEntries([ready, resuming], ['inProgress', 'pending']).map((e) => e.seriesId)
    ).toEqual(['resuming', 'ready'])
    expect(
      sortWatchingEntries([waiting, resuming], ['lastPlayed']).map((e) => e.seriesId)
    ).toEqual(['resuming', 'waiting'])
    expect(
      sortWatchingEntries([waiting, ready], ['airDate']).map((e) => e.seriesId)
    ).toEqual(['ready', 'waiting'])
    expect(
      sortWatchingEntries([waiting, ready], ['title']).map((e) => e.seriesId)
    ).toEqual(['ready', 'waiting'])
  })

  it('falls back to title when no rule is active', () => {
    expect(sortWatchingEntries([waiting, ready], []).map((e) => e.seriesId)).toEqual([
      'ready',
      'waiting'
    ])
  })
})

describe('buildWatchingCards', () => {
  const entries: WatchingEntry[] = [
    {
      seriesId: 'a',
      state: 'next',
      title: 'Series a',
      lastPlayedAt: 2,
      nextPremiereAt: 100,
      label: 'Next: S1E03'
    },
    {
      seriesId: 'b',
      state: 'upcoming',
      title: 'Series b',
      lastPlayedAt: 1,
      nextPremiereAt: 900,
      label: 'Upcoming: S2E01'
    }
  ]

  it('maps series in entry order and keeps a fully watched caught-up series', () => {
    const cards = buildWatchingCards(
      serverUrl,
      [
        seriesItem('b', {
          UserData: { Played: true, UnplayedItemCount: 0, PlayedPercentage: 100 }
        }),
        seriesItem('a')
      ],
      entries
    )

    expect(cards.map((card) => card.id)).toEqual(['a', 'b'])
    expect(cards[0]).toMatchObject({
      kind: 'series',
      title: 'Series a',
      subtitle: 'Next: S1E03',
      shape: 'poster',
      progress: 0.4,
      unplayedCount: 4
    })
    expect(cards[0].image).toContain('/Items/a/Images/Primary')
    // A caught-up show with an upcoming episode is not "watched" for the shelf.
    expect(cards[1].watched).toBe(false)
    expect(cards[1].subtitle).toBe('Upcoming: S2E01')
  })

  it('honours a landscape row override', () => {
    const cards = buildWatchingCards(serverUrl, [seriesItem('a')], [entries[0]], 'landscape')
    expect(cards[0].shape).toBe('landscape')
  })
})

describe('filterStopped', () => {
  const episodeCard = {
    kind: 'episode' as const,
    id: 'ep',
    title: 'Pilot',
    image: null,
    shape: 'landscape' as const,
    seriesId: 's1'
  }

  it('removes episode cards from a stopped series', () => {
    expect(filterStopped([episodeCard], new Set(['s1']))).toEqual([])
    expect(filterStopped([episodeCard], new Set(['other']))).toHaveLength(1)
  })

  it('removes series and movie cards by their own id and keeps unrelated cards', () => {
    const seriesCard = { ...episodeCard, id: 's1', kind: 'series' as const, seriesId: null }
    const movieCard = { ...episodeCard, id: 'm1', kind: 'movie' as const, seriesId: null }
    const otherMovie = { ...movieCard, id: 'm2' }
    expect(filterStopped([seriesCard, movieCard, otherMovie], new Set(['s1', 'm1']))).toEqual([
      otherMovie
    ])
  })
})
