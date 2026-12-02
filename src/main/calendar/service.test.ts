import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CalendarSettings } from '@shared/calendar'
import { defaultCalendarSettings } from '@shared/calendar'
import { addDays, localDay, monthEnd, monthKey, monthStart } from '@shared/day'
import { DEFAULT_HOME_ORDER, defaultWatchingSort } from '@shared/settings'
import type { Settings } from '@shared/types'
import type { BaseItem } from '../jellyfin/types'
import { CalendarStore } from './cache'
import { CalendarHiddenStore } from './hidden'
import { CalendarInterestStore } from './interest'
import { CalendarService, type CalendarLibrary } from './service'

const NOW = new Date(2026, 10, 15, 12, 0, 0) // local 15 Nov 2026
const TODAY = localDay(NOW)
const SCOPE = 'server:user'
const MONTH = { from: '2026-11-01', to: '2026-11-30' }

function baseSettings(calendar: Partial<CalendarSettings> = {}): Settings {
  return {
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
    calendar: { ...defaultCalendarSettings(), tvmaze: false, ...calendar }
  }
}

function episode(overrides: Partial<BaseItem>): BaseItem {
  return {
    Id: 'episode',
    Type: 'Episode',
    Name: 'Episode',
    SeriesId: 'series-1',
    SeriesName: 'Ashfall',
    ParentIndexNumber: 1,
    IndexNumber: 1,
    ImageTags: { Primary: 'tag' },
    SeriesPrimaryImageTag: 'series-tag',
    ...overrides
  }
}

function fakeSecrets(initial: string | null = null): {
  get: () => string | null
  set: (name: string, value: string | null) => void
} {
  let value = initial
  return {
    get: () => value,
    set: (_name: string, next: string | null) => {
      value = next
    }
  }
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  })
}

let directory = ''
let store: CalendarStore
let hidden: CalendarHiddenStore
let interests: CalendarInterestStore
let calls = 0
let tvmazeCalls = 0

const library: CalendarLibrary = {
  currentServerUrl: () => 'http://jellyfin',
  calendarLibraryEpisodes: async () => {
    calls += 1
    return {
      owned: [
        episode({ Id: 'available', PremiereDate: `${TODAY}T00:00:00Z`, IndexNumber: 1 }),
        episode({
          Id: 'available-2',
          PremiereDate: `${TODAY}T00:00:00Z`,
          IndexNumber: 2
        })
      ],
      virtual: [
        episode({
          Id: 'missing',
          LocationType: 'Virtual',
          PremiereDate: `${addDays(TODAY, -2)}T00:00:00Z`,
          IndexNumber: 3
        }),
        episode({
          Id: 'next',
          LocationType: 'Virtual',
          PremiereDate: `${addDays(TODAY, 3)}T00:00:00Z`,
          IndexNumber: 4
        }),
        episode({
          Id: 'upcoming',
          LocationType: 'Virtual',
          PremiereDate: `${addDays(TODAY, 5)}T00:00:00Z`,
          IndexNumber: 5
        })
      ]
    }
  },
  calendarSeriesProviders: async () => [
    { id: 'series-1', name: 'Ashfall', tmdb: '9001', tvdb: '111' }
  ]
}

const tvmazeShow = {
  season: 1,
  number: 1,
  airdate: addDays(TODAY, 4),
  _embedded: {
    show: {
      id: 42,
      name: 'The Far Shore',
      externals: { thetvdb: 4242 },
      webChannel: { name: 'Hulu' },
      image: { medium: 'https://example.test/far-shore.jpg' },
      summary: '<p>A lighthouse keeper finds a door.</p>'
    }
  }
}

const tvmazeSeason = {
  season: 2,
  number: 1,
  airdate: addDays(TODAY, 6),
  _embedded: {
    show: {
      id: 43,
      name: 'Returning Show',
      externals: { thetvdb: 4343 },
      network: { name: 'ABC' },
      image: { medium: 'https://example.test/returning.jpg' }
    }
  }
}

function service(
  settings: Settings,
  secrets = fakeSecrets(null),
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>,
  stopped: ReadonlySet<string> = new Set(),
  lib: CalendarLibrary = library
): CalendarService {  return new CalendarService({
    library: lib,
    settings: { get: () => settings },
    store,
    hidden,
    interest: interests,
    secrets,
    scope: () => SCOPE,
    stopped: () => stopped,
    now: () => NOW,
    fetchImpl:
      fetchImpl ??
      (async (input: string) => {
        if (input.includes('tvmaze.com')) {
          tvmazeCalls += 1
          return new Response(JSON.stringify([tvmazeShow, tvmazeSeason]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        }
        return new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      })
  })
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'jellyfin-calendar-'))
  store = new CalendarStore(() => directory)
  hidden = new CalendarHiddenStore(() => directory)
  interests = new CalendarInterestStore(() => directory)
  calls = 0
  tvmazeCalls = 0
})

afterEach(() => {
  try {
    rmSync(directory, { recursive: true, force: true })
  } catch {
    // Windows may still hold the directory briefly.
  }
})

describe('calendar service', () => {
  it('groups a show with two episodes that day into one card', async () => {
    const feed = await service(baseSettings()).feed({ ...MONTH, view: 'all' })
    const today = feed.days.find((day) => day.day === TODAY)
    expect(today?.events).toHaveLength(1)
    expect(today?.events[0]).toMatchObject({
      title: 'Ashfall',
      episodeCount: 2,
      status: 'available'
    })
  })

  it('returns only days with releases', async () => {
    const feed = await service(baseSettings()).feed({ ...MONTH, view: 'all' })
    expect(feed.days.length).toBeGreaterThan(0)
    expect(feed.days.every((day) => day.events.length > 0)).toBe(true)
    const statuses = feed.days.flatMap((day) => day.events.map((event) => event.status))
    expect(new Set(statuses)).toEqual(new Set(['available', 'missing', 'upcoming']))
  })

  it('keeps only series premieres in the premieres view', async () => {
    const feed = await service(baseSettings({ view: 'premieres' })).feed({
      ...MONTH,
      view: 'premieres'
    })
    const events = feed.days.flatMap((day) => day.events)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ season: 1, episode: 1, isPremiere: true })
  })

  it('applies status filters, hidden shows and stopped shows', async () => {
    const onlyUpcoming = await service(baseSettings({ statuses: ['upcoming'] })).feed({
      ...MONTH,
      view: 'all'
    })
    expect(
      onlyUpcoming.days.every((day) => day.events.every((event) => event.status === 'upcoming'))
    ).toBe(true)

    const instance = service(baseSettings())
    instance.hide({ id: 'series-1', title: 'Ashfall' })
    const hiddenFeed = await instance.feed({ ...MONTH, view: 'all' })
    expect(hiddenFeed.days.flatMap((day) => day.events)).toHaveLength(0)

    const stoppedFeed = await service(
      baseSettings(),
      fakeSecrets(null),
      undefined,
      new Set(['series-1'])
    ).feed({ ...MONTH, view: 'all' })
    expect(stoppedFeed.days.flatMap((day) => day.events)).toHaveLength(0)
  })

  it('shows every network by default and hides the ones switched off', async () => {
    const all = await service(baseSettings({ tvmaze: true })).feed({ ...MONTH, view: 'premieres' })
    expect(all.days.flatMap((day) => day.events).map((event) => event.service?.name)).toContain(
      'Hulu'
    )

    const filtered = await service(
      baseSettings({ tvmaze: true, hiddenNetworks: ['Hulu'] })
    ).feed({ ...MONTH, view: 'premieres' })
    expect(
      filtered.days.flatMap((day) => day.events).map((event) => event.service?.name)
    ).not.toContain('Hulu')
  })

  it('adds an interested new series to Home without homePremieres', async () => {
    const instance = service(baseSettings({ tvmaze: true }))
    await instance.feed({ ...MONTH, view: 'all' })
    const externalDay = addDays(TODAY, 4)
    expect((await instance.digest())?.days.some((day) => day.day === externalDay)).toBe(false)

    instance.setInterest({ id: 'tvmaze:42', title: 'The Far Shore' }, true)
    const feed = await instance.feed({ ...MONTH, view: 'premieres' })
    expect(feed.days.flatMap((day) => day.events).find((event) => event.title === 'The Far Shore')?.interested).toBe(true)
    expect((await instance.digest())?.days.some((day) => day.day === externalDay)).toBe(true)

    instance.setInterest({ id: 'tvmaze:42', title: 'The Far Shore' }, false)
    expect((await instance.digest())?.days.some((day) => day.day === externalDay)).toBe(false)
  })

  it('builds a sparse digest with one entry per show', async () => {
    const instance = service(baseSettings())
    await instance.feed({ ...MONTH, view: 'all' })
    const digest = await instance.digest()
    expect(digest?.days.length).toBeGreaterThan(0)
    expect(digest?.days.every((day) => day.count > 0)).toBe(true)
    expect(digest?.days.find((day) => day.day === TODAY)?.count).toBe(1)
    expect(digest?.days.every((day) => day.images.length <= 2)).toBe(true)
  })

  it('opens one Home day with the releases its card counted', async () => {
    const instance = service(baseSettings())
    await instance.feed({ ...MONTH, view: 'all' })
    const digestDay = (await instance.digest())?.days.find((day) => day.day === TODAY)
    const sheetDay = instance.dayView(TODAY)
    expect(digestDay?.count).toBe(1)
    expect(sheetDay?.events).toHaveLength(digestDay!.count)
    expect(sheetDay?.events[0]).toMatchObject({
      title: 'Ashfall',
      subtitle: '2 episodes',
      status: 'available'
    })
    expect(instance.dayView(addDays(TODAY, 1))).toBeNull()
  })

  it('keeps a new series off the Home day sheet until it is followed', async () => {
    const instance = service(baseSettings({ tvmaze: true }))
    await instance.feed({ ...MONTH, view: 'all' })
    const externalDay = addDays(TODAY, 4)
    expect(instance.dayView(externalDay)).toBeNull()

    instance.setInterest({ id: 'tvmaze:42', title: 'The Far Shore' }, true)
    expect(instance.dayView(externalDay)?.events).toEqual([
      expect.objectContaining({ title: 'The Far Shore', interested: true })
    ])
  })

  it('extends the Home digest in batches and waits for the next month', async () => {
    const far = addDays(TODAY, 40)
    const farLibrary: CalendarLibrary = {
      ...library,
      calendarLibraryEpisodes: async (from, to) => {
        const items = [
          episode({ Id: 'home-today', PremiereDate: `${TODAY}T00:00:00Z` }),
          episode({
            Id: 'home-far',
            LocationType: 'Virtual',
            PremiereDate: `${far}T00:00:00Z`
          })
        ].filter((item) => {
          const day = item.PremiereDate?.slice(0, 10) ?? ''
          return day >= from && day <= to
        })
        return {
          owned: items.filter((item) => item.LocationType !== 'Virtual'),
          virtual: items.filter((item) => item.LocationType === 'Virtual')
        }
      }
    }
    const instance = service(baseSettings(), fakeSecrets(null), undefined, new Set(), farLibrary)
    const key = monthKey(TODAY)
    await instance.feed({ from: monthStart(key), to: monthEnd(key), view: 'all' })

    const first = await instance.digest()
    expect(first?.days.map((day) => day.day)).toContain(TODAY)
    expect(first?.days.map((day) => day.day)).not.toContain(far)
    expect(first?.next).toBe(addDays(TODAY, 28))

    const page = await instance.digestPage(first!.next)
    expect(page?.days.map((day) => day.day)).toContain(far)
    expect(page?.next && page.next > far).toBe(true)
  })

  it('points the digest cursor at the first day it had to omit', async () => {
    const futureLibrary: CalendarLibrary = {
      ...library,
      calendarLibraryEpisodes: async (from, to) => {
        const items = Array.from({ length: 16 }, (_, index) =>
          episode({
            Id: `limit-${index}`,
            LocationType: 'Virtual',
            PremiereDate: `${addDays(TODAY, index)}T00:00:00Z`,
            IndexNumber: index + 1
          })
        ).filter((item) => {
          const day = item.PremiereDate?.slice(0, 10) ?? ''
          return day >= from && day <= to
        })
        return { owned: [], virtual: items }
      }
    }
    const instance = service(baseSettings(), fakeSecrets(null), undefined, new Set(), futureLibrary)
    await instance.feed({ ...MONTH, view: 'all' })

    const digest = await instance.digest()
    expect(digest?.days).toHaveLength(14)
    expect(digest?.days[13].day).toBe(addDays(TODAY, 13))
    expect(digest?.next).toBe(addDays(TODAY, 14))
  })

  it('keeps new series off the Home digest unless asked', async () => {
    const instance = service(baseSettings({ tvmaze: true }))
    await instance.feed({ ...MONTH, view: 'all' })
    const externalDay = addDays(TODAY, 4)
    const digest = await instance.digest()
    expect(digest?.days.some((day) => day.day === externalDay)).toBe(false)

    const withPremieres = service(baseSettings({ tvmaze: true, homePremieres: true }))
    const full = await withPremieres.digest()
    expect(full?.days.some((day) => day.day === externalDay)).toBe(true)
  })

  it('reuses the cached month for a second read', async () => {
    const instance = service(baseSettings())
    await instance.feed({ ...MONTH, view: 'all' })
    await instance.feed({ from: '2026-11-10', to: '2026-11-20', view: 'all' })
    expect(calls).toBe(1)
  })

  it('adds new-series premieres from TVmaze without a key', async () => {
    const feed = await service(baseSettings({ tvmaze: true })).feed({
      ...MONTH,
      view: 'premieres'
    })
    const events = feed.days.flatMap((day) => day.events)
    expect(events).toHaveLength(2)
    expect(events.map((event) => event.title)).toContain('The Far Shore')
    expect(events.find((event) => event.title === 'The Far Shore')).toMatchObject({
      subtitle: 'New series',
      service: { name: 'Hulu' },
      status: 'upcoming'
    })
    expect(feed.sources.find((source) => source.id === 'tvmaze')?.state).toBe('ready')
    expect(tvmazeCalls).toBe(1)
  })

  it('shows external new seasons in the seasons view', async () => {
    const feed = await service(baseSettings({ tvmaze: true })).feed({
      ...MONTH,
      view: 'seasons'
    })
    const events = feed.days.flatMap((day) => day.events)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      title: 'Returning Show',
      subtitle: 'New season 2',
      season: 2,
      episode: 1,
      isPremiere: false
    })
  })

  it('shows a film only on its first US digital date and does not repeat re-releases', async () => {
    const instance = service(
      baseSettings(),
      fakeSecrets('key'),
      async (input: string) => {
        if (input.includes('tvmaze.com')) return json([])
        if (input.includes('/discover/movie')) {
          return json({
            total_pages: 1,
            results: [
              {
                id: 501,
                title: 'The Glass Tide',
                release_date: '2026-10-20',
                poster_path: '/glass.jpg',
                overview: 'A film about a tide.'
              },
              {
                id: 502,
                title: 'Only in Cinemas',
                release_date: '2026-11-18',
                poster_path: '/cinema.jpg',
                overview: ''
              },
              {
                id: 503,
                title: 'The Winter Line',
                release_date: '2026-11-16',
                poster_path: '/winter.jpg',
                overview: 'A first digital release.'
              }
            ]
          })
        }
        if (input.includes('/movie/501/release_dates')) {
          return json({
            results: [
              {
                iso_3166_1: 'US',
                release_dates: [
                  { release_date: '2026-10-20T00:00:00.000Z', type: 4 },
                  { release_date: '2026-11-21T00:00:00.000Z', type: 4 }
                ]
              }
            ]
          })
        }
        if (input.includes('/movie/502/release_dates')) {
          return json({
            results: [
              {
                iso_3166_1: 'US',
                release_dates: [{ release_date: '2026-11-18T00:00:00.000Z', type: 3 }]
              }
            ]
          })
        }
        if (input.includes('/movie/503/release_dates')) {
          return json({
            results: [
              {
                iso_3166_1: 'US',
                release_dates: [{ release_date: '2026-11-16T00:00:00.000Z', type: 4 }]
              }
            ]
          })
        }
        if (input.includes('/discover/tv')) return json({ results: [] })
        return json({ results: [] })
      }
    )

    const feed = await instance.feed({ ...MONTH, view: 'movies' })
    const events = feed.days.flatMap((day) => day.events)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      title: 'The Winter Line',
      day: '2026-11-16',
      subtitle: 'Digital release',
      unit: 'movie',
      status: 'upcoming'
    })
    expect(events.some((event) => event.title === 'The Glass Tide')).toBe(false)

    // The earlier digital date is still the film's date in its own month.
    const october = await instance.feed({
      from: '2026-10-01',
      to: '2026-10-31',
      view: 'movies'
    })
    const octoberEvents = october.days.flatMap((day) => day.events)
    expect(octoberEvents).toEqual([
      expect.objectContaining({ title: 'The Glass Tide', day: '2026-10-20' })
    ])

    expect((await instance.digest())?.days.some((day) => day.day === '2026-11-16')).toBe(false)
    instance.setInterest(
      { id: 'movie:503', title: 'The Winter Line', ids: { tmdb: '503' } },
      true
    )
    expect((await instance.digest())?.days.some((day) => day.day === '2026-11-16')).toBe(true)

    const all = await instance.feed({ ...MONTH, view: 'all' })
    expect(all.days.flatMap((day) => day.events).some((event) => event.unit === 'movie')).toBe(true)

    const premieres = await instance.feed({ ...MONTH, view: 'premieres' })
    expect(
      premieres.days.flatMap((day) => day.events).some((event) => event.unit === 'movie')
    ).toBe(false)
  })

  it('records a TMDb failure without losing library events', async () => {
    const instance = service(
      baseSettings(),
      fakeSecrets('key'),
      async (input: string) =>
        input.includes('tvmaze.com')
          ? new Response(JSON.stringify([]), { status: 200 })
          : new Response('nope', { status: 500 })
    )
    const feed = await instance.feed({ ...MONTH, view: 'all' })
    expect(feed.sources.find((source) => source.id === 'tmdb')?.state).toBe('error')
    expect(feed.days.flatMap((day) => day.events)).not.toHaveLength(0)
  })
})
