import { useCallback, useEffect, useState } from 'react'
import type {
  CalendarHiddenEntry,
  CalendarInterest,
  CalendarNetwork,
  CalendarSettings,
  CalendarStatus,
  CalendarView,
  CalendarWeekStart,
  SourceStatus
} from '@shared/calendar'
import { CALENDAR_STATUSES, CALENDAR_STATUS_LABELS } from '@shared/calendar'
import type { Settings } from '@shared/types'
import { ChoiceRow, SettingGroup, SettingRow } from '../primitives'

/**
 * Calendar settings. The master switch also removes the rail entry and the
 * Home shelf; the rest are sources and defaults.
 */
export function CalendarSection({
  settings,
  update
}: {
  settings: Settings
  update: (next: Partial<Settings>) => void
}): React.JSX.Element {
  const calendar = settings.calendar
  const [hidden, setHidden] = useState<CalendarHiddenEntry[] | null>(null)
  const [interested, setInterested] = useState<CalendarInterest[] | null>(null)
  const [sources, setSources] = useState<SourceStatus[]>([])
  const [networks, setNetworks] = useState<CalendarNetwork[]>([])
  const [hasKey, setHasKey] = useState(false)
  const [key, setKey] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const [list, statuses, keyed, known, interestedList] = await Promise.all([
      window.jellyfin.calendar.hidden().catch(() => [] as CalendarHiddenEntry[]),
      window.jellyfin.calendar.sources().catch(() => [] as SourceStatus[]),
      window.jellyfin.calendar.hasTmdbKey().catch(() => false),
      window.jellyfin.calendar.networks().catch(() => [] as CalendarNetwork[]),
      window.jellyfin.calendar.interest().catch(() => [] as CalendarInterest[])
    ])
    setHidden(list)
    setSources(statuses)
    setHasKey(keyed)
    setNetworks(known)
    setInterested(interestedList)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const patch = (next: Partial<CalendarSettings>): void => {
    update({ calendar: { ...calendar, ...next } })
  }

  const toggleNetwork = (name: string): void => {
    const key = name.toLowerCase()
    const hidden = calendar.hiddenNetworks.some((item) => item.toLowerCase() === key)
    const next = hidden
      ? calendar.hiddenNetworks.filter((item) => item.toLowerCase() !== key)
      : [...calendar.hiddenNetworks, name]
    patch({ hiddenNetworks: next })
  }

  const saveKey = async (value: string | null = key.trim() || null): Promise<void> => {
    if (busy) return
    setBusy(true)
    setNote(null)
    try {
      const status = await window.jellyfin.calendar.setTmdbKey(value)
      setKey('')
      setNote(
        status.state === 'ready'
          ? 'Key saved. The calendar refreshes on the next read.'
          : 'Key removed.'
      )
      await refresh()
    } catch {
      setNote('Could not save the key on this device.')
    } finally {
      setBusy(false)
    }
  }

  const unhide = async (id: string): Promise<void> => {
    const list = await window.jellyfin.calendar.unhide(id).catch(() => null)
    if (list) setHidden(list)
  }

  const removeInterest = async (entry: CalendarInterest): Promise<void> => {
    const list = await window.jellyfin.calendar.setInterest(entry, false).catch(() => null)
    if (list) setInterested(list)
  }

  const clearCache = async (): Promise<void> => {
    await window.jellyfin.calendar.clearCache().catch(() => undefined)
    setNote('Calendar cache cleared. The next visit rebuilds it.')
  }

  const statuses: CalendarStatus[] = calendar.statuses.length ? calendar.statuses : CALENDAR_STATUSES

  return (
    <div className="calendar-settings">
      <SettingGroup title="Feature">
        <SettingRow label="Calendar" state={calendar.enabled ? 'On' : 'Off'} stateOn={calendar.enabled}>
          <button
            type="button"
            className="tab"
            data-focus
            tabIndex={-1}
            aria-pressed={calendar.enabled}
            onClick={() => patch({ enabled: !calendar.enabled })}
          >
            {calendar.enabled ? 'Turn off' : 'Turn on'}
          </button>
        </SettingRow>
        <p className="settings__hint">
          Off hides the Calendar rail entry, the Home shelf and every calendar read. Nothing is
          deleted; the last cache is kept for when it is turned back on.
        </p>

        <ChoiceRow<CalendarView>
          label="Default view"
          value={calendar.view}
          options={[
            { value: 'all', label: 'All releases' },
            { value: 'premieres', label: 'New series' },
            { value: 'seasons', label: 'New seasons' },
            { value: 'movies', label: 'Movies' }
          ]}
          onChange={(view) => patch({ view })}
          hint="New series keeps S01E01. New seasons keeps S02+E01 from TVmaze and the library. Movies shows US digital release dates from TMDb."
        />

        <ChoiceRow<CalendarWeekStart>
          label="Week starts on"
          value={calendar.weekStart}
          options={[
            { value: 'monday', label: 'Monday' },
            { value: 'sunday', label: 'Sunday' }
          ]}
          onChange={(weekStart) => patch({ weekStart })}
        />
      </SettingGroup>

      <SettingGroup title="Sources">
        <SettingRow
          label="TVmaze premieres"
          state={calendar.tvmaze ? 'On' : 'Off'}
          stateOn={calendar.tvmaze}
        >
          <button
            type="button"
            className="tab"
            data-focus
            tabIndex={-1}
            aria-pressed={calendar.tvmaze}
            onClick={() => patch({ tvmaze: !calendar.tvmaze })}
          >
            {calendar.tvmaze ? 'Turn off' : 'Turn on'}
          </button>
        </SettingRow>
        <p className="settings__hint">
          TVmaze needs no key. It supplies new-series premieres, their network and artwork; this is
          what makes the New series view useful without configuring anything.
        </p>

        <div className="settings-field">
          <p className="settings__label">Sources</p>
          {sources.length ? (
            sources.map((source) => (
              <p key={source.id} className={`cal-source is-${source.state}`}>
                <span className="cal-source__name">{source.label}</span>
                <span className="cal-source__detail">
                  {source.state === 'ready'
                    ? 'Ready'
                    : source.state === 'off'
                      ? 'Off'
                      : 'Unavailable'}
                  {source.detail ? ` · ${source.detail}` : ''}
                </span>
              </p>
            ))
          ) : (
            <p className="settings__hint">No source has reported yet.</p>
          )}
        </div>
      </SettingGroup>

      <SettingGroup title="What to show">
        <div className="settings-field">
          <p className="settings__label">Statuses</p>
          <div className="tabs" data-focus-row>
            {CALENDAR_STATUSES.map((status) => {
              const on = statuses.includes(status)
              return (
                <button
                  key={status}
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  data-active={on ? 'true' : undefined}
                  aria-pressed={on}
                  onClick={() => {
                    const next = on
                      ? statuses.filter((item) => item !== status)
                      : [...statuses, status]
                    if (!next.length) return
                    patch({
                      statuses: next.length === CALENDAR_STATUSES.length ? [] : next
                    })
                  }}
                >
                  {CALENDAR_STATUS_LABELS[status]}
                </button>
              )
            })}
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              disabled={!calendar.statuses.length}
              onClick={() => patch({ statuses: [] })}
            >
              All
            </button>
          </div>
        </div>
      </SettingGroup>

      <SettingGroup title="TMDb">
        <p className="settings__hint">
          A TMDb key is optional for series and required for the Movies view. It adds the TMDb
          catalogue, the network filter and US digital film dates. It is stored on this device with
          the same protection as the Jellyfin token. It is never sent to the renderer or written to
          logs.
        </p>

        <div className="settings-field">
          <label className="field">
            <span className="field__label">TMDb API key or v4 read token</span>
            <input
              className="field__input"
              type="password"
              value={key}
              placeholder={hasKey ? 'A key is saved' : 'Paste a key, then Save'}
              data-focus
              onChange={(event) => setKey(event.target.value)}
            />
          </label>
          <div className="button-row" data-focus-row>
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              disabled={busy}
              onClick={() => void saveKey()}
            >
              {busy ? 'Saving…' : 'Save key'}
            </button>
            {hasKey ? (
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={busy}
                onClick={() => void saveKey(null)}
              >
                Remove key
              </button>
            ) : null}
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              onClick={() => void clearCache()}
            >
              Clear cache
            </button>
          </div>
          {note ? <p className="settings__hint">{note}</p> : null}
        </div>

        <p className="settings__hint">
          This product uses the TMDb API but is not endorsed or certified by TMDb.
        </p>

        <div className="settings-field">
          <p className="settings__label">Networks</p>
          <p className="settings__hint">
            Every network found in the calendar data is listed here and shown by default. Turn one
            off to hide its releases. Open a month or two and come back to discover more.
          </p>
          <div className="tabs" data-focus-row>
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              disabled={!calendar.hiddenNetworks.length}
              onClick={() => patch({ hiddenNetworks: [] })}
            >
              Show all
            </button>
          </div>
          {networks.length ? (
            <div className="settings__order">
              {networks.map((network) => {
                const hidden = calendar.hiddenNetworks.some(
                  (name) => name.toLowerCase() === network.name.toLowerCase()
                )
                return (
                  <SettingRow
                    key={network.name}
                    label={network.name}
                    state={`${network.count}`}
                  >
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      data-active={hidden ? undefined : 'true'}
                      aria-pressed={!hidden}
                      aria-label={`${hidden ? 'Show' : 'Hide'} ${network.name}`}
                      onClick={() => toggleNetwork(network.name)}
                    >
                      {hidden ? 'Off' : 'On'}
                    </button>
                  </SettingRow>
                )
              })}
            </div>
          ) : (
            <p className="settings__hint">
              No networks known yet. Open the calendar once, then return here.
            </p>
          )}
        </div>
      </SettingGroup>

      <SettingGroup title="Home shelf">
        <div className="settings-field">
          <p className="settings__label">Upcoming shelf</p>
          <div className="tabs" data-focus-row>
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              data-active={!calendar.homePremieres ? 'true' : undefined}
              aria-pressed={!calendar.homePremieres}
              onClick={() => patch({ homePremieres: false })}
            >
              My shows only
            </button>
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              data-active={calendar.homePremieres ? 'true' : undefined}
              aria-pressed={calendar.homePremieres}
              onClick={() => patch({ homePremieres: true })}
            >
              My shows + new series
            </button>
          </div>
          <p className="settings__hint">
            The Calendar screen always has a New series view. This only decides whether titles
            outside your library also appear on Home.
          </p>
        </div>
      </SettingGroup>

      <SettingGroup title="Hidden titles">
        <p className="settings__hint">
          Hidden from this account's calendar only. Nothing is marked watched, and the title stays in
          the library, Search and Favourites.
        </p>
        {hidden === null ? (
          <p className="settings__hint">Loading…</p>
        ) : hidden.length ? (
          <div className="settings__order">
            {hidden.map((entry) => (
              <SettingRow key={entry.id} label={entry.title}>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  onClick={() => void unhide(entry.id)}
                >
                  Show again
                </button>
              </SettingRow>
            ))}
          </div>
        ) : (
          <p className="settings__hint">Nothing hidden.</p>
        )}
      </SettingGroup>

      <SettingGroup title="Interested titles">
        <p className="settings__hint">
          Titles you added from their sheet. These stay on Home → Upcoming even when the shelf is set
          to My shows only.
        </p>
        {interested === null ? (
          <p className="settings__hint">Loading…</p>
        ) : interested.length ? (
          <div className="settings__order">
            {interested.map((entry) => (
              <SettingRow key={entry.id} label={entry.title}>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  onClick={() => void removeInterest(entry)}
                >
                  Remove
                </button>
              </SettingRow>
            ))}
          </div>
        ) : (
          <p className="settings__hint">Nothing added yet.</p>
        )}
      </SettingGroup>
    </div>
  )
}
