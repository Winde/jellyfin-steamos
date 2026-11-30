import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CalendarDigestDay } from '@shared/calendar'
import type { Row } from '@shared/types'
import { onFocusChange, setFocused } from '../nav/focus'
import { dayMonth, weekdayShort } from './dates'

const PREFETCH_CARDS = 3
const PREFETCH_PX = 600
const SKELETON_CARDS = 4
/** Stop walking empty windows after roughly half a year. */
const MAX_EMPTY_PAGES = 6

function mergeDays(
  current: readonly CalendarDigestDay[],
  incoming: readonly CalendarDigestDay[]
): CalendarDigestDay[] {
  const byDay = new Map(current.map((day) => [day.day, day]))
  for (const day of incoming) byDay.set(day.day, day)
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
}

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
      data-day-card
      data-day={day}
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

function DaySkeleton(): React.JSX.Element {
  return (
    <button
      type="button"
      className="day-card day-card--skeleton"
      data-focus
      data-day-skeleton
      tabIndex={-1}
      aria-label="Loading more days"
      aria-busy="true"
    >
      <span className="day-card__head">
        <span className="skeleton skeleton--day-label" />
        <span className="skeleton skeleton--day-label skeleton--day-label--wide" />
      </span>
      <span className="day-card__art">
        <span className="skeleton skeleton--day-card-art" />
      </span>
      <span className="skeleton skeleton--day-card-count" />
    </button>
  )
}

/**
 * The Home shelf: one card per day that has a release. Empty days are not
 * rendered at all; a day with two episodes of one show is one card.
 *
 * The strip keeps going past the first Home digest. Reaching the last few
 * cards (or scrolling near the right edge) loads another window from the
 * calendar and shows skeleton cards while it arrives.
 */
export function DayStripRow({
  row,
  onSelect
}: {
  row: Row
  onSelect: (day: string) => void
}): React.JSX.Element | null {
  const [days, setDays] = useState<CalendarDigestDay[]>(row.days ?? [])
  const [loading, setLoading] = useState(false)
  const [focusNew, setFocusNew] = useState(false)
  const daysRef = useRef(days)
  const nextRef = useRef<string | null>(row.nextDay ?? null)
  const busy = useRef(false)
  const focusDay = useRef<string | null>(null)
  const track = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const merged = mergeDays(daysRef.current, row.days ?? [])
    daysRef.current = merged
    setDays(merged)
  }, [row.days])

  useEffect(() => {
    if (!row.nextDay) return
    const cursor =
      nextRef.current && nextRef.current > row.nextDay ? nextRef.current : row.nextDay
    if (cursor !== nextRef.current) nextRef.current = cursor
  }, [row.nextDay])

  const loadMore = useCallback(async (): Promise<void> => {
    let from = nextRef.current
    if (busy.current || !from) return
    busy.current = true
    setLoading(true)
    let newDay: string | null = null
    try {
      for (let attempt = 0; attempt < MAX_EMPTY_PAGES && from; attempt += 1) {
        const page = await window.jellyfin.calendar.digestPage(from)
        const fresh = page?.days ?? []
        if (fresh.length) {
          const existing = new Set(daysRef.current.map((day) => day.day))
          const added = fresh.filter((day) => !existing.has(day.day))
          if (added.length) {
            const merged = mergeDays(daysRef.current, added)
            daysRef.current = merged
            setDays(merged)
            newDay = added[0].day
          }
          const cursor = page?.next ?? null
          nextRef.current = cursor
          break
        }
        // No page means the source failed or the calendar was switched off.
        // Keep the cursor so the next focus or scroll can retry.
        if (!page) break
        const cursor = page.next
        if (!cursor || cursor <= from) {
          nextRef.current = null
          break
        }
        from = cursor
        nextRef.current = cursor
      }
    } catch {
      // Keep the cursor so the next focus or scroll can retry.
    } finally {
      // The skeleton card that held focus disappears; land on the first new
      // card, or on the old last card so Right can try again.
      const active = document.activeElement as HTMLElement | null
      if (active?.hasAttribute('data-day-skeleton')) {
        const last = daysRef.current[daysRef.current.length - 1]?.day ?? null
        focusDay.current = newDay ?? last
        if (focusDay.current) setFocusNew(true)
      }
      busy.current = false
      setLoading(false)
    }
  }, [])

  useLayoutEffect(() => {
    if (!focusNew) return
    setFocusNew(false)
    const day = focusDay.current
    const target = day
      ? track.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)
      : null
    if (target) setFocused(target, true, false)
  }, [focusNew, days])

  useEffect(() => {
    return onFocusChange((element) => {
      const elementTrack = track.current
      if (!element || !elementTrack || !elementTrack.contains(element)) return
      if (element.hasAttribute('data-day-skeleton')) {
        void loadMore()
        return
      }
      if (!element.hasAttribute('data-day-card')) return
      const cards = Array.from(
        elementTrack.querySelectorAll<HTMLElement>('[data-day-card]')
      )
      const index = cards.indexOf(element)
      if (index >= 0 && index >= cards.length - PREFETCH_CARDS) void loadMore()
    })
  }, [loadMore])

  useEffect(() => {
    const element = track.current
    if (!element) return
    const check = (): void => {
      if (element.scrollWidth - element.scrollLeft - element.clientWidth < PREFETCH_PX) {
        void loadMore()
      }
    }
    element.addEventListener('scroll', check, { passive: true })
    return () => element.removeEventListener('scroll', check)
  }, [loadMore])

  if (!days.length) return null
  return (
    <section className="row row--days" aria-busy={loading || undefined}>
      <div className="row__head">
        <h2 className="row__title">{row.title}</h2>
      </div>
      <div className="row__scroller">
        <div className="row__track" data-focus-row ref={track}>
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
          {loading
            ? Array.from({ length: SKELETON_CARDS }).map((_, index) => (
                <DaySkeleton key={`day-skeleton-${index}`} />
              ))
            : null}
        </div>
        <span className="row__fade" aria-hidden />
      </div>
      {loading ? (
        <span className="sr-only" role="status">
          Loading more release days…
        </span>
      ) : null}
    </section>
  )
}
