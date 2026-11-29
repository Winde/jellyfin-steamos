import type { CalendarStatus, SourceStatus } from '@shared/calendar'
import { CALENDAR_STATUSES, CALENDAR_STATUS_LABELS } from '@shared/calendar'

/**
 * Inline filter bar. Keeping it inline rather than in a dialog means the
 * global d-pad handler keeps working without a second modal stack.
 */
export function FilterPanel({
  statuses,
  sources,
  onChange
}: {
  statuses: CalendarStatus[]
  sources: SourceStatus[]
  onChange: (next: CalendarStatus[]) => void
}): React.JSX.Element {
  const active = statuses.length ? statuses : CALENDAR_STATUSES
  const toggle = (status: CalendarStatus): void => {
    const next = active.includes(status)
      ? active.filter((item) => item !== status)
      : [...active, status]
    // Keep at least one status: an empty list means "show everything".
    if (!next.length) return
    // Storing the full set would be redundant; an empty list already means all.
    onChange(next.length === CALENDAR_STATUSES.length ? [] : next)
  }

  return (
    <div className="cal-filters" data-focus-group>
      <div className="cal-filters__row">
        <span className="tabs__label">Show</span>
        <div className="tabs" data-focus-row>
          {CALENDAR_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              data-active={active.includes(status) ? 'true' : undefined}
              aria-pressed={active.includes(status)}
              onClick={() => toggle(status)}
            >
              {CALENDAR_STATUS_LABELS[status]}
            </button>
          ))}
          <button
            type="button"
            className="tab"
            data-focus
            tabIndex={-1}
            disabled={!statuses.length}
            onClick={() => onChange([])}
          >
            All
          </button>
        </div>
      </div>
      <div className="cal-filters__sources">
        {sources.map((source) => (
          <p key={source.id} className={`cal-source is-${source.state}`}>
            <span className="cal-source__name">{source.label}</span>
            <span className="cal-source__detail">
              {source.state === 'ready' ? 'Ready' : source.state === 'off' ? 'Off' : 'Unavailable'}
              {source.detail ? ` · ${source.detail}` : ''}
            </span>
          </p>
        ))}
      </div>
    </div>
  )
}
