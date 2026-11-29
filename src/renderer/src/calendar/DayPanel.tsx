import type { CalendarEvent } from '@shared/calendar'
import { dayLabel, isToday, statusText } from './dates'

function EventCard({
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

/**
 * The selected day. The presentation scales with the number of shows (one
 * full card, two to three across, more as a three-column grid) and always
 * renders every show; the panel scrolls instead of hiding some behind a
 * "+N more".
 */
export function DayPanel({
  day,
  events,
  onSelect
}: {
  day: string
  events: CalendarEvent[]
  onSelect: (event: CalendarEvent) => void
}): React.JSX.Element {
  const count = events.length
  const size = count === 1 ? 'hero' : count <= 3 ? 'medium' : 'small'
  const ordered = [...events].sort(
    (a, b) => Number(Boolean(b.interested)) - Number(Boolean(a.interested))
  )

  return (
    <aside className="cal-side">
      <div className="cal-side__head">
        <h2 className="cal-side__title">
          {isToday(day) ? 'Today · ' : ''}
          {dayLabel(day)}
        </h2>
        <span className="cal-side__count">
          {count ? (count === 1 ? '1 release' : `${count} releases`) : 'Nothing'}
        </span>
      </div>

      {count ? (
        <div className={`cal-side__grid size-${size}`} data-focus-row>
          {ordered.map((event) => (
            <EventCard key={event.id} event={event} size={size} onSelect={onSelect} />
          ))}
        </div>
      ) : (
        <p className="empty cal-side__empty">Nothing on this day.</p>
      )}
    </aside>
  )
}
