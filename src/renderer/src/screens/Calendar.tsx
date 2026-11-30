import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  CalendarEvent,
  CalendarSettings,
  CalendarStatus,
  CalendarView
} from '@shared/calendar'
import { defaultCalendarSettings } from '@shared/calendar'
import {
  addMonths,
  localDay,
  monthEnd,
  monthKey,
  monthStart
} from '@shared/day'
import type { Card, Settings } from '@shared/types'
import { ErrorNote } from '../components/ui'
import { RefreshNote } from '../components/RefreshNote'
import { eventCard } from '../calendar/card'
import { DayPanelSkeleton, MonthSkeleton } from '../calendar/CalendarSkeleton'
import { DayPanel } from '../calendar/DayPanel'
import { FilterPanel } from '../calendar/FilterPanel'
import { MonthGrid } from '../calendar/MonthGrid'
import { monthTitle } from '../calendar/dates'
import { errorMessage } from '../lib/errors'
import { useAsync } from '../lib/useAsync'
import { focusFirst, setFocused } from '../nav/focus'

const MONTHS_BACK = 3
const MONTHS_FORWARD = 12

const VIEW_LABELS: Record<CalendarView, string> = {
  all: 'All releases',
  premieres: 'New series',
  seasons: 'New seasons',
  movies: 'Movies'
}

const EMPTY_STATE: Record<CalendarView, { title: string; hint: string }> = {
  all: {
    title: 'No releases this month.',
    hint: 'New episodes of your shows appear here once Jellyfin knows their air dates. '
  },
  premieres: {
    title: 'No series premieres in this month.',
    hint: 'TVmaze lists upcoming premieres; already-aired ones come from the library or an optional TMDb key. '
  },
  seasons: {
    title: 'No new seasons in this month.',
    hint: 'New seasons come from TVmaze and the episodes Jellyfin knows for your library. '
  },
  movies: {
    title: 'No movie releases in this month.',
    hint: 'TMDb reports US digital release dates for the most popular films. '
  }
}

export interface CalendarProps {
  onOpen: (card: Card) => void
  onShowEvent: (event: CalendarEvent) => void
  initialDay?: string
  refreshKey?: number
  /** Prev/next pager from the shoulder buttons, owned by App's input handler. */
  pageRequest?: { delta: number; id: number } | null
}

export function Calendar({
  onOpen,
  onShowEvent,
  initialDay,
  refreshKey = 0,
  pageRequest = null
}: CalendarProps): React.JSX.Element {
  const today = localDay()
  const [calendar, setCalendar] = useState<CalendarSettings | null>(null)
  const [month, setMonth] = useState(() => monthKey(initialDay ?? today))
  const [selected, setSelected] = useState(initialDay ?? today)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const focusMonth = useRef(true)

  useEffect(() => {
    let cancelled = false
    window.jellyfin.settings
      .get()
      .then((settings: Settings) => {
        if (cancelled) return
        setCalendar(settings.calendar)
        const day = initialDay ?? localDay()
        setMonth(monthKey(day))
        setSelected(day)
      })
      .catch(() => {
        if (!cancelled) setCalendar(defaultCalendarSettings())
      })
    return () => {
      cancelled = true
    }
    // initialDay is the route's day and does not change while mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const view: CalendarView = calendar?.view ?? 'all'
  const viewLabel = VIEW_LABELS[view]
  const empty = EMPTY_STATE[view]
  const statuses = calendar?.statuses ?? []
  const statusKey = statuses.join(',')
  const weekStart = calendar?.weekStart ?? 'monday'
  const rangeFrom = monthStart(month)
  const rangeTo = monthEnd(month)

  const feed = useAsync(
    () =>
      window.jellyfin.calendar.feed({
        from: monthStart(month),
        to: monthEnd(month),
        view
      }),
    [month, view, statusKey, refreshKey, retry],
    { keepData: true }
  )

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const day of feed.data?.days ?? []) map.set(day.day, day.events)
    return map
  }, [feed.data])

  const monthEvents = useMemo(
    () => [...byDay.values()].reduce((total, events) => total + events.length, 0),
    [byDay]
  )

  // The feed keeps its previous value while the next range loads. Only the
  // load of the range on screen is allowed to draw the grid.
  const loaded = Boolean(
    feed.data &&
      feed.data.from === rangeFrom &&
      feed.data.to === rangeTo &&
      feed.data.view === view
  )
  const showSkeleton = !loaded && !(feed.error && feed.data)

  // On a month or view change, never leave the panel on an empty day when the
  // month has releases. A deliberate move to an empty day is kept, and a day
  // opened from Home is deliberate too: keep it even when this view or the
  // filters leave it empty instead of jumping to the month's first release.
  const ensured = useRef('')
  const keepInitialDay = useRef(Boolean(initialDay))
  useEffect(() => {
    if (!feed.data || !calendar || !loaded) return
    const key = `${feed.data.from}:${feed.data.to}:${feed.data.view}`
    if (ensured.current === key) return
    ensured.current = key
    const keep = keepInitialDay.current && selected === initialDay
    keepInitialDay.current = false
    if (keep) return
    if (!(byDay.get(selected) ?? []).length) {
      const first = feed.data.days[0]?.day
      if (first) setSelected(first)
    }
  }, [feed.data, byDay, selected, calendar, initialDay, loaded])

  useEffect(() => {
    if (!pageRequest) return
    const next = addMonths(month, pageRequest.delta)
    const min = addMonths(monthKey(today), -MONTHS_BACK)
    const max = addMonths(monthKey(today), MONTHS_FORWARD)
    if (next < min || next > max) return
    const fromGrid = Boolean(document.activeElement?.closest('.month__grid'))
    setMonth(next)
    setSelected(next === monthKey(today) ? today : monthStart(next))
    // Only follow the page when the viewer was already in the grid. A shoulder
    // press from the toolbar leaves focus on the control they used.
    focusMonth.current = fromGrid
    // month is read to compute the next page; the effect is driven by pageRequest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageRequest])

  useLayoutEffect(() => {
    if (!feed.data || !focusMonth.current) return
    focusMonth.current = false
    // A control the viewer reached while the month was loading keeps focus.
    const active = document.activeElement
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      root.current?.contains(active) &&
      !active.closest('.month__grid')
    ) {
      return
    }
    const cell = root.current?.querySelector<HTMLElement>(`[data-day="${selected}"]`)
    if (cell) setFocused(cell)
    else focusFirst('.month__grid [data-focus]', root.current ?? undefined)
  }, [feed.data, selected])

  const save = (patch: Partial<CalendarSettings>): void => {
    const next = { ...(calendar ?? defaultCalendarSettings()), ...patch }
    setCalendar(next)
    void window.jellyfin.settings.set({ calendar: next }).catch(() => undefined)
  }

  const changeStatuses = (next: CalendarStatus[]): void => {
    save({ statuses: next })
  }

  const goMonth = (delta: number): void => {
    const next = addMonths(month, delta)
    const min = addMonths(monthKey(today), -MONTHS_BACK)
    const max = addMonths(monthKey(today), MONTHS_FORWARD)
    if (next < min || next > max) return
    const fromGrid = Boolean(document.activeElement?.closest('.month__grid'))
    setMonth(next)
    setSelected(next === monthKey(today) ? today : monthStart(next))
    // Paging from the toolbar keeps focus on the button that was pressed.
    focusMonth.current = fromGrid
  }

  const goToday = (): void => {
    setMonth(monthKey(today))
    setSelected(today)
    focusMonth.current = true
  }

  const openDay = (day: string): void => {
    setSelected(day)
    window.setTimeout(() => {
      focusFirst('.cal-side [data-focus]', root.current ?? undefined)
    }, 0)
  }

  const open = (event: CalendarEvent): void => {
    const card = eventCard(event)
    if (card) onOpen(card)
    else onShowEvent(event)
  }

  if (feed.error && !feed.data) {
    return (
      <div className="screen screen--center" ref={root}>
        <ErrorNote>{errorMessage(feed.error, 'Could not load the calendar.')}</ErrorNote>
        <div className="button-row" data-focus-row>
          <button
            type="button"
            className="button button--primary"
            data-focus
            tabIndex={-1}
            onClick={() => setRetry((count) => count + 1)}
          >
            Try again
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="screen screen--split cal-screen"
      ref={root}
      aria-busy={showSkeleton ? true : undefined}
    >
      <RefreshNote
        refreshing={Boolean(feed.data?.stale) || feed.refreshing}
        error={feed.error}
        hasData={Boolean(feed.data)}
      />
      <header className="browse__head">
        <h1 className="browse__title">Calendar</h1>
        <p className="browse__sub">
          {monthTitle(month)} · {viewLabel}
          {loaded && monthEvents
            ? ` · ${monthEvents} ${monthEvents === 1 ? 'card' : 'cards'}`
            : ''}
        </p>
      </header>

      <div className="tabs cal-toolbar" data-focus-row>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          aria-label="Previous month"
          onClick={() => goMonth(-1)}
        >
          ‹
        </button>
        <button type="button" className="tab" data-focus tabIndex={-1} onClick={goToday}>
          Today
        </button>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          aria-label="Next month"
          onClick={() => goMonth(1)}
        >
          ›
        </button>

        <span className="tabs__label">View</span>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          data-active={view === 'all' ? 'true' : undefined}
          aria-pressed={view === 'all'}
          onClick={() => save({ view: 'all' })}
        >
          All
        </button>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          data-active={view === 'premieres' ? 'true' : undefined}
          aria-pressed={view === 'premieres'}
          onClick={() => save({ view: 'premieres' })}
        >
          New series
        </button>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          data-active={view === 'seasons' ? 'true' : undefined}
          aria-pressed={view === 'seasons'}
          onClick={() => save({ view: 'seasons' })}
        >
          New seasons
        </button>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          data-active={view === 'movies' ? 'true' : undefined}
          aria-pressed={view === 'movies'}
          onClick={() => save({ view: 'movies' })}
        >
          Movies
        </button>

        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          aria-expanded={filtersOpen}
          data-active={filtersOpen ? 'true' : undefined}
          onClick={() => setFiltersOpen((current) => !current)}
        >
          Filters
        </button>
      </div>

      <div className="cal-layout">
        <div className="cal-month">
          {filtersOpen ? (
            <FilterPanel
              statuses={statuses}
              sources={feed.data?.sources ?? []}
              onChange={changeStatuses}
            />
          ) : null}

          {showSkeleton ? (
            <MonthSkeleton month={month} weekStart={weekStart} />
          ) : (
            <MonthGrid
              month={month}
              weekStart={weekStart}
              byDay={byDay}
              selected={selected}
              onFocusDay={setSelected}
              onOpenDay={openDay}
            />
          )}

          {view === 'movies' ? (
            <p className="cal-hint">
              Movie dates from TMDb. This product uses the TMDb API but is not endorsed or certified
              by TMDb.
            </p>
          ) : null}

          {loaded && !monthEvents ? (
            <div className="cal-empty">
              <p className="empty">{empty.title}</p>
              <p className="cal-hint">
                {empty.hint}
                {[
                  ...new Map(
                    (feed.data?.sources ?? []).map((source) => [source.id, source])
                  ).values()
                ]
                  .map(
                    (source) =>
                      `${source.label}: ${
                        source.state === 'ready'
                          ? 'ready'
                          : source.state === 'off'
                            ? 'off'
                            : source.detail ?? 'unavailable'
                      }`
                  )
                  .join(' · ')}
              </p>
            </div>
          ) : null}
        </div>

        {showSkeleton ? (
          <DayPanelSkeleton day={selected} />
        ) : (
          <DayPanel day={selected} events={byDay.get(selected) ?? []} onSelect={open} />
        )}
      </div>
    </div>
  )
}
