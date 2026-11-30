// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarDigest, CalendarDigestDay } from '@shared/calendar'
import type { JellyfinApi, Row } from '@shared/types'
import { setFocused } from '../nav/focus'
import { DayStripRow } from './DayStripRow'

const DAYS: CalendarDigestDay[] = [
  { day: '2026-12-01', count: 1, images: [] },
  { day: '2026-12-02', count: 2, images: [] },
  { day: '2026-12-03', count: 1, images: [] },
  { day: '2026-12-04', count: 1, images: [] },
  { day: '2026-12-05', count: 3, images: [] }
]

function row(nextDay = '2026-12-06'): Row {
  return {
    id: 'upcoming',
    title: 'Upcoming',
    shape: 'poster',
    items: [],
    template: 'day-strip',
    days: DAYS,
    nextDay
  }
}

function mount(digestPage: (from: string) => Promise<CalendarDigest | null>): void {
  window.jellyfin = { calendar: { digestPage } } as unknown as JellyfinApi
  render(<DayStripRow row={row()} onSelect={vi.fn()} />)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  setFocused(null)
})

describe('Home Upcoming strip', () => {
  it('shows skeletons and loads another batch near the last card', async () => {
    let resolvePage: (page: CalendarDigest | null) => void = () => undefined
    const digestPage = vi.fn(
      () =>
        new Promise<CalendarDigest | null>((resolve) => {
          resolvePage = resolve
        })
    )
    mount(digestPage)

    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-day-card]'))
    act(() => cards[cards.length - 1].focus())

    await waitFor(() => expect(digestPage).toHaveBeenCalledWith('2026-12-06'))
    expect(document.querySelectorAll('[data-day-skeleton]')).toHaveLength(4)

    await act(async () => {
      resolvePage({
        days: [{ day: '2026-12-06', count: 1, images: [] }],
        next: '2027-01-03'
      })
    })

    await waitFor(() =>
      expect(document.querySelectorAll('[data-day-skeleton]')).toHaveLength(0)
    )
    expect(document.querySelectorAll('[data-day-card]')).toHaveLength(6)
  })

  it('walks through empty windows until it finds another release day', async () => {
    const digestPage = vi
      .fn<(from: string) => Promise<CalendarDigest | null>>()
      .mockResolvedValueOnce({ days: [], next: '2027-01-03' })
      .mockResolvedValueOnce({
        days: [{ day: '2027-01-03', count: 1, images: [] }],
        next: '2027-01-31'
      })
    mount(digestPage)

    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-day-card]'))
    act(() => cards[cards.length - 1].focus())

    await waitFor(() =>
      expect(document.querySelectorAll('[data-day-card]')).toHaveLength(6)
    )
    expect(digestPage).toHaveBeenNthCalledWith(1, '2026-12-06')
    expect(digestPage).toHaveBeenNthCalledWith(2, '2027-01-03')
  })

  it('hands focus from a loading card to the first new day', async () => {
    let resolvePage: (page: CalendarDigest | null) => void = () => undefined
    const digestPage = vi.fn(
      () =>
        new Promise<CalendarDigest | null>((resolve) => {
          resolvePage = resolve
        })
    )
    mount(digestPage)

    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-day-card]'))
    act(() => cards[cards.length - 1].focus())
    await waitFor(() =>
      expect(document.querySelector('[data-day-skeleton]')).toBeTruthy()
    )

    const skeleton = document.querySelector<HTMLElement>('[data-day-skeleton]')
    act(() => skeleton?.focus())

    await act(async () => {
      resolvePage({
        days: [{ day: '2026-12-06', count: 1, images: [] }],
        next: '2027-01-03'
      })
    })

    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-day')).toBe('2026-12-06')
    )
  })
})
