import type { CalendarEvent, CalendarWeekStart } from '@shared/calendar'
import { compareCalendarEvents } from '@shared/calendar'
import { monthGrid } from '@shared/day'
import { dayMonth, isToday } from './dates'

export const WEEKDAYS: Record<CalendarWeekStart, string[]> = {
  monday: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
  sunday: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
}

export function MonthGrid({
  month,
  weekStart,
  byDay,
  selected,
  onFocusDay,
  onOpenDay
}: {
  month: string
  weekStart: CalendarWeekStart
  byDay: ReadonlyMap<string, CalendarEvent[]>
  selected: string
  onFocusDay: (day: string) => void
  onOpenDay: (day: string) => void
}): React.JSX.Element {
  const cells = monthGrid(month, weekStart)
  return (
    <div className="month">
      <div className="month__head" aria-hidden>
        {WEEKDAYS[weekStart].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div className="month__grid" data-focus-row>
        {cells.map((day, index) => {
          if (!day) return <span className="month-cell is-blank" key={`blank-${index}`} />
          const events = byDay.get(day) ?? []
          const following = events.some((event) => event.interested)
          // The most important release is the salient one: put it first in the
          // mosaic.
          const ordered = [...events].sort(compareCalendarEvents)
          const preview = ordered.slice(0, 3)
          const more = events.length - preview.length
          const single = preview.length === 1 ? preview[0] : null
          return (
            <button
              type="button"
              key={day}
              className={[
                'month-cell',
                isToday(day) ? 'is-today' : '',
                selected === day ? 'is-selected' : '',
                following ? 'is-following' : '',
                events.length ? `is-${events[0].status}` : 'is-empty'
              ]
                .filter(Boolean)
                .join(' ')}
              data-focus
              data-day={day}
              tabIndex={-1}
              title={events.map((event) => event.title).join(', ') || undefined}
              onFocus={() => onFocusDay(day)}
              onClick={() => onOpenDay(day)}
              aria-label={`${dayMonth(day)}, ${
                events.length === 1 ? '1 release' : `${events.length} releases`
              }${following ? ', following' : ''}`}
            >
              <span className="month-cell__head">
                <span className="month-cell__num">{Number(day.slice(8))}</span>
                {following ? (
                  <span className="month-cell__follow" title="Following">
                    ★
                  </span>
                ) : null}
                {events.length ? <span className="month-cell__count">{events.length}</span> : null}
              </span>
              {preview.length ? (
                <span className={`month-cell__art n${preview.length}`}>
                  {preview.map((event, position) => (
                    <span className="month-cell__frame" key={event.id}>
                      {event.image || event.poster ? (
                        <img
                          src={(event.image ?? event.poster) as string}
                          alt=""
                          loading="lazy"
                          draggable={false}
                        />
                      ) : (
                        <span className="month-cell__fallback" aria-hidden>
                          {event.title.slice(0, 1)}
                        </span>
                      )}
                      {position === 0 && single ? (
                        <span className="month-cell__title">{single.title}</span>
                      ) : null}
                    </span>
                  ))}
                  {more > 0 ? <span className="month-cell__more">+{more}</span> : null}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
