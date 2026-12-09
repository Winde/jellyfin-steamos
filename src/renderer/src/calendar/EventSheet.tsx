import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CalendarEvent } from '@shared/calendar'
import type { Trailer } from '@shared/types'
import { focusWithin } from '../nav/focus'
import { trailerQueryForEvent } from '../lib/trailer'
import { dayLabel, statusText } from './dates'

/**
 * Details for one calendar release. A library title offers its own page; a
 * title outside the library offers the follow and hide actions. Both can open
 * the calendar day. Nothing navigates away until one of those actions is
 * chosen, so a Home day sheet stays open while the viewer reads a title.
 */
export function EventSheet({
  event,
  onClose,
  onOpen,
  onOpenCalendar,
  onHide,
  onInterest,
  onTrailer
}: {
  event: CalendarEvent
  onClose: () => void
  onOpen: (event: CalendarEvent) => void
  onOpenCalendar: (event: CalendarEvent) => void
  onHide: (event: CalendarEvent) => void
  onInterest: (event: CalendarEvent, on: boolean) => void
  onTrailer: (trailer: Trailer, title: string) => void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [interested, setInterested] = useState(event.interested ?? false)
  const [trailer, setTrailer] = useState<Trailer | null>(null)
  const inLibrary = Boolean(event.seriesId || event.itemId)
  useEffect(() => {
    setInterested(event.interested ?? false)
  }, [event.id, event.interested])
  useEffect(() => {
    let cancelled = false
    setTrailer(null)
    const api = window.jellyfin?.trailers
    if (!api) return
    void api
      .find(trailerQueryForEvent(event))
      .then((found) => {
        if (!cancelled) setTrailer(found)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [event])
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
              {inLibrary
                ? event.status === 'upcoming'
                  ? 'This is in your library but has not aired yet. Open it to see the series or episode.'
                  : 'This is in your library. Open it to see the series or episode.'
                : event.unit === 'movie'
                  ? 'This film is not in the library. Add it to Upcoming to keep its digital release on Home.'
                  : 'This title is not in the library, so there is nothing to play yet. Add it to Upcoming to follow its releases on Home.'}
            </p>
            <div className="dialog__actions" data-focus-row>
              {trailer ? (
                <button
                  type="button"
                  className="button button--ghost"
                  data-focus
                  tabIndex={-1}
                  onClick={() => onTrailer(trailer, event.title)}
                >
                  Watch trailer
                </button>
              ) : null}
              {inLibrary ? (
                <button
                  type="button"
                  className="button button--primary"
                  data-focus
                  tabIndex={-1}
                  onClick={() => onOpen(event)}
                >
                  {event.itemId && event.unit === 'episode' ? 'Open episode' : 'Open series'}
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
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => onOpenCalendar(event)}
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
