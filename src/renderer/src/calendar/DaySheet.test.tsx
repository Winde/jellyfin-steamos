// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent } from '@shared/calendar'
import type { JellyfinApi } from '@shared/types'
import { setFocused } from '../nav/focus'
import { DaySheet } from './DaySheet'

function event(index: number): CalendarEvent {
  return {
    id: `event-${index}`,
    unit: 'episode',
    title: `Show ${index}`,
    image: null,
    poster: null,
    day: '2026-12-01',
    status: 'upcoming',
    sources: ['library'],
    episodeCount: 1
  }
}

function mount(events: CalendarEvent[] | null): {
  day: ReturnType<typeof vi.fn>
  onOpen: ReturnType<typeof vi.fn>
  onClose: ReturnType<typeof vi.fn>
  onOpenCalendar: ReturnType<typeof vi.fn>
} {
  const day = vi.fn().mockResolvedValue(events ? { day: '2026-12-01', events } : null)
  window.jellyfin = { calendar: { day } } as unknown as JellyfinApi
  const onOpen = vi.fn()
  const onClose = vi.fn()
  const onOpenCalendar = vi.fn()
  render(
    <DaySheet
      day="2026-12-01"
      onOpen={onOpen}
      onClose={onClose}
      onOpenCalendar={onOpenCalendar}
    />
  )
  return { day, onOpen, onClose, onOpenCalendar }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  setFocused(null)
})

describe('Home day sheet', () => {
  it('lists every release behind the day card', async () => {
    const { day } = mount([event(1), event(2)])

    await waitFor(() => expect(screen.getByText('2 releases')).toBeTruthy())
    expect(day).toHaveBeenCalledWith('2026-12-01')
    expect(document.querySelectorAll('.day-sheet__grid .day-event')).toHaveLength(2)
    expect(screen.queryByText(/more/)).toBeNull()
  })

  it('opens a release and the calendar day', async () => {
    const { onOpen, onOpenCalendar } = mount([event(1), event(2)])
    await waitFor(() => expect(screen.getByText('2 releases')).toBeTruthy())

    fireEvent.click(document.querySelector('.day-sheet__grid .day-event') as HTMLElement)
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'event-1' }))

    fireEvent.click(screen.getByRole('button', { name: 'Open in calendar' }))
    expect(onOpenCalendar).toHaveBeenCalledWith('2026-12-01')
  })

  it('keeps focus on the first release once the list arrives', async () => {
    mount([event(1), event(2)])
    await waitFor(() => expect(screen.getByText('2 releases')).toBeTruthy())

    expect(document.activeElement?.closest('.day-sheet__grid')).toBeTruthy()
  })

  it('says so when the day has no releases any more', async () => {
    mount(null)
    await waitFor(() =>
      expect(screen.getByText('This day has no releases in Upcoming now.')).toBeTruthy()
    )
    expect(screen.getByText('No releases on this day now.')).toBeTruthy()
  })
})
