import type { CalendarWeekStart } from '@shared/calendar'
import { monthGrid } from '@shared/day'
import { SkeletonBlock } from '../components/Skeleton'
import { dayLabel, isToday } from './dates'
import { WEEKDAYS } from './MonthGrid'

/**
 * The month grid while its feed is loading. The day numbers and blanks come
 * from the real grid, so nothing moves when the releases arrive.
 */
export function MonthSkeleton({
  month,
  weekStart
}: {
  month: string
  weekStart: CalendarWeekStart
}): React.JSX.Element {
  const cells = monthGrid(month, weekStart)
  return (
    <div className="month month--skeleton" aria-hidden>
      <div className="month__head">
        {WEEKDAYS[weekStart].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div className="month__grid">
        {cells.map((day, index) => {
          if (!day) return <span className="month-cell is-blank" key={`blank-${index}`} />
          return (
            <span
              key={day}
              className={`month-cell is-skeleton${isToday(day) ? ' is-today' : ''}`}
            >
              <span className="month-cell__head">
                <span className="month-cell__num">{Number(day.slice(8))}</span>
              </span>
              <SkeletonBlock className="skeleton--day-art" />
            </span>
          )
        })}
      </div>
    </div>
  )
}

/** The selected day while the month feed is loading. */
export function DayPanelSkeleton({ day }: { day: string }): React.JSX.Element {
  return (
    <aside className="cal-side cal-side--skeleton" aria-hidden>
      <div className="cal-side__head">
        <h2 className="cal-side__title">
          {isToday(day) ? 'Today · ' : ''}
          {dayLabel(day)}
        </h2>
        <SkeletonBlock className="skeleton--panel-count" />
      </div>
      <div className="cal-side__grid size-hero">
        <span className="day-event day-event--hero">
          <SkeletonBlock className="skeleton--hero-art" />
          <SkeletonBlock className="skeleton--hero-title" />
          <SkeletonBlock className="skeleton--hero-sub" />
          <SkeletonBlock className="skeleton--pill" />
        </span>
      </div>
    </aside>
  )
}
