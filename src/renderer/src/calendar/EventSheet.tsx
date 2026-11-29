import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CalendarEvent } from '@shared/calendar'
import { focusWithin } from '../nav/focus'
import { dayLabel, statusText } from './dates'

/**
 * Details for a title that has no page in this library. Episodes and series
 * that exist open their normal detail page instead; this sheet is the
 * external-only case, plus the "hide this show" action and the per-show
 * "Add to Upcoming" switch.
 */
export function EventSheet({
  event,
  onClose,
  onOpen,
  onHide,
  onInterest
}: {
  event: CalendarEvent
  onClose: () => void
  onOpen: (event: CalendarEvent) => void
  onHide: (event: CalendarEvent) => void
  onInterest: (event: CalendarEvent, on: boolean) => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [interested, setInterested] = useState(event.interested ?? false)
  useEffect(() => {
    setInterested(event.interested ?? false)
  }, [event.id, event.interested])
  useLayoutEffect(() => {
    if (ref.current) focusWithin(ref.current)
  }, [])

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog dialog--event"
        role="dialog"
        aria-modal="true"
        aria-label={event.title}
        ref={ref}
        onClick={(click) => click.stopPropagation()}
      >
        <div className="event-sheet">
          <div className="event-sheet__art">
            {event.poster || event.image ? (
              <img src={(event.poster ?? event.image) as string} alt="" draggable={false} />
            ) : (
              <span aria-hidden>{event.title.slice(0, 1).toUpperCase()}</span>
            )}
          </div>
          <div className="event-sheet__body">
            <h2 className="dialog__title">{event.title}</h2>
            <p className="event-sheet__meta">
              {[event.subtitle, event.service?.name, dayLabel(event.day)].filter(Boolean).join(' · ')}
            </p>
            <p className={`cal-pill is-${event.status}`}>{statusText(event)}</p>
            {event.note ? <p className="event-sheet__note">{event.note}</p> : null}
            <p className="event-sheet__hint">
              {event.unit === 'movie'
                ? 'This film is not in the library. Add it to Upcoming to keep its digital release on Home.'
                : 'This title is not in the library, so there is nothing to play yet. Add it to Upcoming to follow its releases on Home.'}
            </p>
            <div className="dialog__actions" data-focus-row>
              {event.seriesId || event.itemId ? (
                <button
                  type="button"
                  className="button button--primary"
                  data-focus
                  tabIndex={-1}
                  onClick={() => onOpen(event)}
                >
                  Open in library
                </button>
              ) : (
                <button
                  type="button"
                  className={interested ? 'button button--ghost' : 'button button--primary'}
                  data-focus
                  tabIndex={-1}
                  aria-pressed={interested}
                  onClick={() => {
                    const next = !interested
                    setInterested(next)
                    onInterest(event, next)
                  }}
                >
                  {interested ? 'In Upcoming ✓' : 'Add to Upcoming'}
                </button>
              )}
              <button
                type="button"
                className={event.seriesId || event.itemId ? 'button button--ghost' : 'button button--primary'}
                data-focus
                tabIndex={-1}
                onClick={onClose}
              >
                Close
              </button>
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => onHide(event)}
              >
                Hide this title
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
