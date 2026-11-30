import type { CalendarEvent } from '@shared/calendar'
import { compareCalendarEvents } from '@shared/calendar'
import { dayLabel, isToday } from './dates'
import { EventCard } from './EventCard'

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
  const ordered = [...events].sort(compareCalendarEvents)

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
