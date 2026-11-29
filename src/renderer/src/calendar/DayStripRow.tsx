import type { CalendarDigestDay } from '@shared/calendar'
import type { Row } from '@shared/types'
import { dayMonth, weekdayShort } from './dates'

function DayCard({
  day,
  count,
  images,
  following = 0,
  followed = [],
  label,
  onSelect
}: {
  day: string
  count: number
  images: (string | null)[]
  following?: number
  followed?: boolean[]
  label: string
  onSelect: (day: string) => void
}): React.JSX.Element {
  const art = images.filter((image): image is string => Boolean(image)).slice(0, 2)
  const countLabel = count === 1 ? '1 release' : `${count} releases`
  const followLabel = following ? ` · ${following} followed` : ''
  return (
    <button
      type="button"
      className="day-card"
      data-focus
      tabIndex={-1}
      onClick={() => onSelect(day)}
      aria-label={`${countLabel} on ${day}${followLabel}`}
    >
      <span className="day-card__head">
        <span className="day-card__weekday">{weekdayShort(day)}</span>
        <span className="day-card__date">{label}</span>
      </span>
      <span className="day-card__art">
        {art.length ? (
          art.map((image, index) => (
            <span className="day-card__shot" key={`${image}-${index}`}>
              <img src={image} alt="" loading="lazy" draggable={false} />
              {followed[index] ? (
                <span className="day-card__shot-follow" title="Following">
                  ★
                </span>
              ) : null}
            </span>
          ))
        ) : (
          <span className="day-card__empty" aria-hidden>
            —
          </span>
        )}
      </span>
      <span className="day-card__count">
        {countLabel}
        {followLabel}
      </span>
    </button>
  )
}

/**
 * The Home shelf: one card per day that has a release. Empty days are not
 * rendered at all; a day with two episodes of one show is one card.
 */
export function DayStripRow({
  row,
  onSelect
}: {
  row: Row
  onSelect: (day: string) => void
}): React.JSX.Element | null {
  const days: CalendarDigestDay[] = row.days ?? []
  if (!days.length) return null
  return (
    <section className="row row--days">
      <div className="row__head">
        <h2 className="row__title">{row.title}</h2>
      </div>
      <div className="row__scroller">
        <div className="row__track" data-focus-row>
          {days.map((day) => (
            <DayCard
              key={day.day}
              day={day.day}
              count={day.count}
              images={day.images}
              following={day.following}
              followed={day.followed}
              label={dayMonth(day.day)}
              onSelect={onSelect}
            />
          ))}
        </div>
        <span className="row__fade" aria-hidden />
      </div>
    </section>
  )
}
