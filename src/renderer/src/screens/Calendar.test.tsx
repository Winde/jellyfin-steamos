// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent, CalendarFeed } from '@shared/calendar'
import { defaultCalendarSettings } from '@shared/calendar'
import { addDays, addMonths, localDay, monthEnd, monthKey, monthStart } from '@shared/day'
import type { Card, JellyfinApi, Settings } from '@shared/types'
import { DEFAULT_HOME_ORDER, defaultWatchingSort } from '@shared/settings'
import { monthTitle } from '../calendar/dates'
import { Calendar } from './Calendar'

const TODAY = localDay()
const MONTH_LABEL = monthTitle(monthKey(TODAY))

const ashfall: CalendarEvent = {
  id: 'show:series-1:today',
  unit: 'series',
  title: 'Ashfall',
  subtitle: '2 episodes',
  seriesId: 'series-1',
  itemId: 'episode-1',
  image: null,
  poster: null,
  day: TODAY,
  status: 'available',
  sources: ['library'],
  season: 1,
  episode: 1,
  episodeCount: 2
}

const farShore: CalendarEvent = {
  id: 'show:tmdb:9001',
  showId: 'tmdb:9001',
  unit: 'series',
  title: 'The Far Shore',
  subtitle: 'New series',
  image: null,
  poster: null,
  day: addDays(TODAY, 2),
  status: 'upcoming',
  sources: ['tvmaze', 'tmdb'],
  service: { id: 'name:hulu', name: 'Hulu' },
  season: 1,
  episode: 1,
  isPremiere: true
}

const movie: CalendarEvent = {
  id: 'tmdb:movie:501:soon',
  showId: 'movie:501',
  ids: { tmdb: '501' },
  unit: 'movie',
  title: 'The Glass Tide',
  subtitle: 'Digital release',
  image: null,
  poster: null,
  day: addDays(TODAY, 3),
  status: 'upcoming',
  sources: ['tmdb']
}

function feed(view: CalendarFeed['view']): CalendarFeed {
  const events =
    view === 'movies'
      ? [movie]
      : view === 'premieres'
        ? [farShore]
        : view === 'seasons'
          ? []
          : [ashfall, farShore, movie]
  const days = new Map<string, CalendarEvent[]>()
  for (const event of events) {
    const list = days.get(event.day) ?? []
    list.push(event)
    days.set(event.day, list)
  }
  return {
    from: monthStart(monthKey(TODAY)),
    to: monthEnd(monthKey(TODAY)),
    view,
    days: [...days].map(([day, list]) => ({ day, events: list })),
    sources: [
      { id: 'library', label: 'Jellyfin library', state: 'ready', detail: null },
      { id: 'tvmaze', label: 'TVmaze premieres', state: 'ready', detail: null },
      { id: 'tmdb', label: 'TMDb', state: 'ready', detail: null }
    ],
    generatedAt: new Date().toISOString(),
    stale: false
  }
}

function settings(): Settings {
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
    calendar: defaultCalendarSettings()
  }
}

function mount(
  feedImpl: (range: { from: string; to: string; view: CalendarFeed['view'] }) => Promise<CalendarFeed> =
    async (range) => feed(range.view),
  initialDay?: string
) {
  const onOpen = vi.fn((_card: Card) => undefined)
  const onShowEvent = vi.fn((_event: CalendarEvent) => undefined)
  const set = vi.fn(async (next: Partial<Settings>) => ({ ...settings(), ...next }))
  const calls: { from: string; to: string; view: string }[] = []
  window.jellyfin = {
    settings: { get: async () => settings(), set },
    calendar: {
      feed: async (range: { from: string; to: string; view: CalendarFeed['view'] }) => {
        calls.push(range)
        return feedImpl(range)
      },
      digest: async () => null,
      sources: async () => feed('all').sources,
      networks: async () => [],
      hidden: async () => [],
      hide: async () => [],
      unhide: async () => [],
      interest: async () => [],
      setInterest: async () => [],
      clearCache: async () => undefined,
      setTmdbKey: async () => feed('all').sources[2],
      hasTmdbKey: async () => false
    }
  } as unknown as JellyfinApi
  const view = render(
    <Calendar onOpen={onOpen} onShowEvent={onShowEvent} initialDay={initialDay} />
  )
  return { onOpen, onShowEvent, set, calls, rerender: view.rerender }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
})

describe('Calendar month screen', () => {
  it('shows a skeleton instead of a spinner while the first month loads', async () => {
    let release = (): void => undefined
    mount(
      (range) =>
        new Promise<CalendarFeed>((resolve) => {
          release = () => resolve(feed(range.view))
        })
    )

    expect(document.querySelector('.month--skeleton')).toBeTruthy()
    expect(document.querySelector('.cal-side--skeleton')).toBeTruthy()
    expect(screen.queryByText('Loading the calendar')).toBeNull()
    expect(screen.getByText('Calendar')).toBeTruthy()

    await act(async () => {
      release()
    })

    expect(document.querySelector('.month--skeleton')).toBeNull()
    expect(document.querySelector(`[data-day="${TODAY}"]`)).toBeTruthy()
  })

  it('keeps the loaded month on screen while it refreshes', async () => {
    let call = 0
    let release = (): void => undefined
    const { onOpen, onShowEvent, rerender } = mount((range) => {
      call += 1
      if (call === 1) return Promise.resolve(feed(range.view))
      return new Promise<CalendarFeed>((resolve) => {
        release = () => resolve(feed(range.view))
      })
    })

    await screen.findAllByRole('button', { name: /Ashfall/ })
    rerender(<Calendar onOpen={onOpen} onShowEvent={onShowEvent} refreshKey={1} />)

    expect(await screen.findByText('Updating…')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Ashfall/ }).length).toBeGreaterThan(0)

    await act(async () => {
      release()
    })
  })

  it('opens on the current month and fetches that month', async () => {
    const { calls } = mount()
    expect(await screen.findByText(new RegExp(`${MONTH_LABEL}\\b`))).toBeTruthy()
    await waitFor(() => expect(calls.length).toBeGreaterThan(0))
    expect(calls[0]).toMatchObject({
      from: monthStart(monthKey(TODAY)),
      to: monthEnd(monthKey(TODAY)),
      view: 'all'
    })
  })

  it('keeps the day chosen on Home when this view has no release there', async () => {
    const day = monthStart(monthKey(TODAY))
    const releaseDay = addDays(day, 2)
    const release: CalendarEvent = {
      ...ashfall,
      id: 'show:series-1:release',
      day: releaseDay
    }
    mount(
      async (range) => ({
        from: range.from,
        to: range.to,
        view: range.view,
        days: [{ day: releaseDay, events: [release] }],
        sources: feed('all').sources,
        generatedAt: new Date().toISOString(),
        stale: false
      }),
      day
    )

    await waitFor(() =>
      expect(
        document.querySelector(`[data-day="${day}"]`)?.classList.contains('is-selected')
      ).toBe(true)
    )
  })

  it('shows one card per show in the day panel and opens it', async () => {
    const { onOpen } = mount()
    const cards = await screen.findAllByRole('button', { name: /Ashfall/ })
    fireEvent.click(cards[cards.length - 1])
    expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'series-1', kind: 'series' })
    )
    expect(screen.getByText('2 episodes')).toBeTruthy()
  })

  it('opens filters without moving focus', async () => {
    mount()
    const filters = await screen.findByRole('button', { name: 'Filters' })
    filters.focus()
    fireEvent.click(filters)
    expect(await screen.findByRole('button', { name: 'Missing' })).toBeTruthy()
    expect(document.activeElement).toBe(filters)
  })

  it('keeps focus on a status toggle after the feed reloads', async () => {
    const { calls } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }))
    const missing = await screen.findByRole('button', { name: 'Missing' })
    missing.focus()
    fireEvent.click(missing)
    await waitFor(() => expect(calls.length).toBeGreaterThan(1))
    expect(document.activeElement).toBe(missing)
  })

  it('keeps focus on the New series switch', async () => {
    mount()
    const switchView = await screen.findByRole('button', { name: 'New series' })
    switchView.focus()
    fireEvent.click(switchView)
    await waitFor(() => expect(document.activeElement).toBe(switchView))
  })

  it('pages months when the bumper action arrives', async () => {
    const { calls, rerender, onOpen, onShowEvent } = mount()
    await screen.findByText(new RegExp(`${MONTH_LABEL}\\b`))
    rerender(
      <Calendar
        onOpen={onOpen}
        onShowEvent={onShowEvent}
        pageRequest={{ delta: 1, id: 1 }}
      />
    )
    await waitFor(() =>
      expect(calls.some((call) => call.from === monthStart(addMonths(monthKey(TODAY), 1)))).toBe(
        true
      )
    )
  })

  it('keeps focus on the pager when the month changes', async () => {
    const { calls } = mount()
    const next = await screen.findByRole('button', { name: 'Next month' })
    next.focus()
    fireEvent.click(next)
    await waitFor(() =>
      expect(calls.some((call) => call.from === monthStart(addMonths(monthKey(TODAY), 1)))).toBe(
        true
      )
    )
    expect(document.activeElement).toBe(next)
  })

  it('switches to the New series view and refetches', async () => {
    const { set, calls, onShowEvent } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'New series' }))
    await waitFor(() =>
      expect(set).toHaveBeenCalledWith({
        calendar: expect.objectContaining({ view: 'premieres' })
      })
    )
    await waitFor(() => expect(calls.some((call) => call.view === 'premieres')).toBe(true))
    const card = await screen.findByRole('button', { name: /The Far Shore/ })
    expect(card).toBeTruthy()
    expect(onShowEvent).not.toHaveBeenCalled()
  })

  it('switches to the Movies view, refetches and opens a film sheet', async () => {
    const { set, calls, onShowEvent } = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Movies' }))
    await waitFor(() =>
      expect(set).toHaveBeenCalledWith({
        calendar: expect.objectContaining({ view: 'movies' })
      })
    )
    await waitFor(() => expect(calls.some((call) => call.view === 'movies')).toBe(true))
    const card = await screen.findByRole('button', { name: /The Glass Tide/ })
    fireEvent.click(card)
    expect(onShowEvent).toHaveBeenCalledWith(expect.objectContaining({ unit: 'movie' }))
    expect(screen.getByText(/This product uses the TMDb API/)).toBeTruthy()
  })

  it('has no released strip or week columns', async () => {
    mount()
    await screen.findByText(new RegExp(`${MONTH_LABEL}\\b`))
    expect(screen.queryByText('Released in the last 7 days')).toBeNull()
    expect(document.querySelector('.cal-week')).toBeNull()
    expect(document.querySelector(`[data-day="${TODAY}"]`)).toBeTruthy()
  })
})
