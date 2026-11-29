// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEvent } from '@shared/calendar'
import { DayPanel } from './DayPanel'

function event(index: number): CalendarEvent {
  return {
    id: `event-${index}`,
    unit: 'episode',
    title: `Show ${index}`,
    image: null,
    poster: null,
    day: '2026-12-01',
    status: 'available',
    sources: ['library'],
    episodeCount: 1
  }
}

afterEach(() => {
  cleanup()
})

describe('selected day panel', () => {
  it('renders every release, with no "+N more"', () => {
    const events = Array.from({ length: 8 }, (_, index) => event(index + 1))
    render(<DayPanel day="2026-12-01" events={events} onSelect={vi.fn()} />)
    const cards = screen.getAllByRole('button')
    expect(cards).toHaveLength(8)
    expect(screen.queryByText(/more/)).toBeNull()
    expect(screen.getByText('8 releases')).toBeTruthy()
  })

  it('uses one full card for a single release', () => {
    render(<DayPanel day="2026-12-01" events={[event(1)]} onSelect={vi.fn()} />)
    expect(document.querySelectorAll('.day-event--hero')).toHaveLength(1)
    expect(screen.getByText('1 release')).toBeTruthy()
  })

  it('uses the medium grid for two or three releases', () => {
    const { rerender } = render(
      <DayPanel day="2026-12-01" events={[event(1), event(2)]} onSelect={vi.fn()} />
    )
    expect(document.querySelectorAll('.day-event--medium')).toHaveLength(2)
    rerender(
      <DayPanel day="2026-12-01" events={[event(1), event(2), event(3)]} onSelect={vi.fn()} />
    )
    expect(document.querySelectorAll('.day-event--medium')).toHaveLength(3)
  })

  it('orders the cards by importance', () => {
    render(
      <DayPanel
        day="2026-12-02"
        events={[
          { ...event(1), title: 'In a Holidaze', importance: 2.2 },
          { ...event(2), title: 'LA BOLA NEGRA', importance: 48.7 },
          { ...event(3), title: 'The Man with the Bag', importance: 13.9 }
        ]}
        onSelect={vi.fn()}
      />
    )
    const titles = screen
      .getAllByRole('button')
      .map((button) => button.querySelector('.day-event__title')?.textContent)
    expect(titles).toEqual(['LA BOLA NEGRA', 'The Man with the Bag', 'In a Holidaze'])
  })
})
