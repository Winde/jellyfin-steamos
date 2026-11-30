import type { CalendarEvent } from '@shared/calendar'
import { statusText } from './dates'

/** One release card, shared by the calendar's day panel and Home's day sheet. */
export function EventCard({
  event,
  size,
  onSelect
}: {
  event: CalendarEvent
  size: 'hero' | 'medium' | 'small'
  onSelect: (event: CalendarEvent) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`day-event day-event--${size} is-${event.status}`}
      data-focus
      tabIndex={-1}
      onClick={() => onSelect(event)}
      aria-label={`${event.title}, ${event.subtitle ?? ''}, ${statusText(event)}${
        event.interested ? ', following' : ''
      }`}
    >
      <span className="day-event__art">
        {event.poster || event.image ? (
          <img
            src={(event.poster ?? event.image) as string}
            alt=""
            loading="lazy"
            draggable={false}
          />
        ) : (
          <span className="day-event__fallback" aria-hidden>
            {event.title.slice(0, 1).toUpperCase()}
          </span>
        )}
        {event.interested ? (
          <span className="day-event__flag">★ Following</span>
        ) : null}
        {event.watched ? (
          <span className="day-event__watched" aria-hidden>
            ✓
          </span>
        ) : null}
      </span>
      <span className="day-event__title">{event.title}</span>
      <span className="day-event__sub">
        {[event.subtitle, event.service?.name].filter(Boolean).join(' · ')}
      </span>
      <span className={`cal-pill is-${event.status}`}>{statusText(event)}</span>
    </button>
  )
}
