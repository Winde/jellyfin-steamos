// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

function feed(view: CalendarFeed['view']): CalendarFeed {
  const events = view === 'premieres' ? [farShore] : [ashfall, farShore]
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
      { id: 'tmdb', label: 'TMDb premieres', state: 'off', detail: null }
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

function mount() {
  const onOpen = vi.fn((_card: Card) => undefined)
  const onShowEvent = vi.fn((_event: CalendarEvent) => undefined)
  const set = vi.fn(async (next: Partial<Settings>) => ({ ...settings(), ...next }))
  const calls: { from: string; to: string; view: string }[] = []
  window.jellyfin = {
    settings: { get: async () => settings(), set },
    calendar: {
      feed: async (range: { from: string; to: string; view: CalendarFeed['view'] }) => {
        calls.push(range)
        return feed(range.view)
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
  const view = render(<Calendar onOpen={onOpen} onShowEvent={onShowEvent} />)
  return { onOpen, onShowEvent, set, calls, rerender: view.rerender }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
})

describe('Calendar month screen', () => {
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

  it('has no released strip or week columns', async () => {
    mount()
    await screen.findByText(new RegExp(`${MONTH_LABEL}\\b`))
    expect(screen.queryByText('Released in the last 7 days')).toBeNull()
    expect(document.querySelector('.cal-week')).toBeNull()
    expect(document.querySelector(`[data-day="${TODAY}"]`)).toBeTruthy()
  })
})
