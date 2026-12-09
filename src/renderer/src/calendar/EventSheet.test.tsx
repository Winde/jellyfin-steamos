// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent } from '@shared/calendar'
import type { JellyfinApi } from '@shared/types'
import { setFocused } from '../nav/focus'
import { EventSheet } from './EventSheet'

function event(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'event-1',
    unit: 'series',
    title: 'Ashfall',
    subtitle: 'New series',
    image: null,
    poster: null,
    day: '2026-12-01',
    status: 'upcoming',
    sources: ['library'],
    ...overrides
  }
}

function mount(value: CalendarEvent): {
  onOpen: ReturnType<typeof vi.fn>
  onOpenCalendar: ReturnType<typeof vi.fn>
  onClose: ReturnType<typeof vi.fn>
  onHide: ReturnType<typeof vi.fn>
  onInterest: ReturnType<typeof vi.fn>
  onTrailer: ReturnType<typeof vi.fn>
} {
  const onOpen = vi.fn()
  const onOpenCalendar = vi.fn()
  const onClose = vi.fn()
  const onHide = vi.fn()
  const onInterest = vi.fn()
  const onTrailer = vi.fn()
  render(
    <EventSheet
      event={value}
      onOpen={onOpen}
      onOpenCalendar={onOpenCalendar}
      onClose={onClose}
      onHide={onHide}
      onInterest={onInterest}
      onTrailer={onTrailer}
    />
  )
  return { onOpen, onOpenCalendar, onClose, onHide, onInterest, onTrailer }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  setFocused(null)
})

describe('calendar release details', () => {
  it('opens a library title from its own page action', () => {
    const value = event({ seriesId: 'series-1' })
    const { onOpen, onOpenCalendar } = mount(value)

    expect(
      screen.getByText(
        'This is in your library but has not aired yet. Open it to see the series or episode.'
      )
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open series' }))
    expect(onOpen).toHaveBeenCalledWith(value)

    fireEvent.click(screen.getByRole('button', { name: 'Open in calendar' }))
    expect(onOpenCalendar).toHaveBeenCalledWith(value)
  })

  it('keeps an episode inside the same detail step', () => {
    const value = event({
      unit: 'episode',
      itemId: 'episode-1',
      seriesId: 'series-1',
      subtitle: 'S1E04',
      status: 'missing'
    })
    const { onOpen } = mount(value)

    fireEvent.click(screen.getByRole('button', { name: 'Open episode' }))
    expect(onOpen).toHaveBeenCalledWith(value)
  })

  it('offers follow and the calendar day for an external title', () => {
    const value = event()
    const { onInterest, onOpenCalendar } = mount(value)

    fireEvent.click(screen.getByRole('button', { name: 'Add to Upcoming' }))
    expect(onInterest).toHaveBeenCalledWith(value, true)
    expect(screen.getByRole('button', { name: 'In Upcoming ✓' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Open in calendar' }))
    expect(onOpenCalendar).toHaveBeenCalledWith(value)
  })

  it('offers a trailer only when one was found', async () => {
    const find = vi.fn().mockResolvedValue({
      youtubeId: 'dQw4w9WgXcQ',
      title: 'Ashfall trailer',
      source: 'tmdb'
    })
    window.jellyfin = { trailers: { find } } as unknown as JellyfinApi
    const value = event({ ids: { tmdb: '9001' } })
    const { onTrailer } = mount(value)

    const button = await screen.findByRole('button', { name: 'Watch trailer' })
    expect(find).toHaveBeenCalledWith({
      title: 'Ashfall',
      kind: 'series',
      tmdbId: '9001',
      itemId: null,
      seriesId: null
    })
    fireEvent.click(button)
    expect(onTrailer).toHaveBeenCalledWith(
      { youtubeId: 'dQw4w9WgXcQ', title: 'Ashfall trailer', source: 'tmdb' },
      'Ashfall'
    )
  })

  it('shows no trailer action when the lookup finds none', async () => {
    const find = vi.fn().mockResolvedValue(null)
    window.jellyfin = { trailers: { find } } as unknown as JellyfinApi
    mount(event())

    await waitFor(() => expect(find).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Watch trailer' })).toBeNull()
  })
})
