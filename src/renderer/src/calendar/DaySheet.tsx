import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CalendarEvent } from '@shared/calendar'
import { SkeletonBlock } from '../components/Skeleton'
import { ErrorNote } from '../components/ui'
import { useAsync } from '../lib/useAsync'
import { focusWithin, setFocused } from '../nav/focus'
import { dayLabel, isToday } from './dates'
import { EventCard } from './EventCard'

/**
 * The releases on one Home Upcoming day. The calendar screen is a month with
 * its own view; this sheet is the day the viewer actually chose, so it uses the
 * Home shelf's rule and can never open on a day the saved view hides.
 */
export function DaySheet({
  day,
  onClose,
  onOpen,
  onOpenCalendar,
  refreshKey = 0
}: {
  day: string
  onClose: () => void
  onOpen: (event: CalendarEvent) => void
  onOpenCalendar: (day: string) => void
  refreshKey?: number
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const landed = useRef(false)
  const { data, error, loading } = useAsync(
    () => window.jellyfin.calendar.day(day),
    [day, refreshKey],
    { keepData: true }
  )
  const events = data?.events ?? []
  const count = events.length
  const following = events.filter((event) => event.interested).length
  const size = count <= 1 ? 'hero' : count <= 3 ? 'medium' : 'small'
  const summary = loading
    ? 'Loading releases…'
    : count
      ? `${count === 1 ? '1 release' : `${count} releases`}${
          following ? ` · ${following} followed` : ''
        }`
      : 'No releases on this day now.'

  // The dialog holds focus from the moment it opens, before the list arrives.
  useLayoutEffect(() => {
    if (ref.current) focusWithin(ref.current)
  }, [])

  // Once the list is drawn, land on the first release. A later refresh keeps
  // the viewer where they were unless their card was removed.
  useEffect(() => {
    if (!data || !ref.current) return
    const active = document.activeElement as HTMLElement | null
    const inside = Boolean(active?.isConnected && ref.current.contains(active))
    if (!landed.current) {
      landed.current = true
      const first = ref.current.querySelector<HTMLElement>('.day-sheet__grid [data-focus]')
      if (first) setFocused(first, false, false)
      return
    }
    if (inside) return
    const next =
      ref.current.querySelector<HTMLElement>('.day-sheet__grid [data-focus]') ??
      ref.current.querySelector<HTMLElement>('[data-focus]')
    if (next) setFocused(next, false, false)
  }, [data])

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog dialog--day"
        role="dialog"
        aria-modal="true"
        aria-label={`Upcoming on ${dayLabel(day)}`}
        ref={ref}
        onClick={(click) => click.stopPropagation()}
      >
        <div className="day-sheet">
          <header className="day-sheet__head">
            <p className="day-sheet__eyebrow">Upcoming</p>
            <h2 className="dialog__title day-sheet__title">
              {isToday(day) ? 'Today · ' : ''}
              {dayLabel(day)}
            </h2>
            <p className="day-sheet__sub">{summary}</p>
          </header>

          {loading && !data ? (
            <div className="day-sheet__grid" aria-hidden>
              {Array.from({ length: 3 }).map((_, index) => (
                <span className="day-event day-event--small" key={index}>
                  <span className="day-event__art">
                    <SkeletonBlock className="skeleton--hero-art" />
                  </span>
                  <SkeletonBlock className="skeleton--hero-title" />
                  <SkeletonBlock className="skeleton--hero-sub" />
                  <SkeletonBlock className="skeleton--pill" />
                </span>
              ))}
            </div>
          ) : error && !data ? (
            <ErrorNote>{error}</ErrorNote>
          ) : !count ? (
            <p className="empty day-sheet__empty">This day has no releases in Upcoming now.</p>
          ) : (
            <div
              className={`cal-side__grid day-sheet__grid size-${size}`}
              data-focus-row
            >
              {events.map((event) => (
                <EventCard key={event.id} event={event} size={size} onSelect={onOpen} />
              ))}
            </div>
          )}

          <footer className="dialog__actions" data-focus-row>
            <button
              type="button"
              className="button button--primary"
              data-focus
              tabIndex={-1}
              onClick={() => onOpenCalendar(day)}
            >
              Open in calendar
            </button>
            <button
              type="button"
              className="button button--ghost"
              data-focus
              tabIndex={-1}
              onClick={onClose}
            >
              Close
            </button>
          </footer>
        </div>
      </div>
    </div>
  )
}
