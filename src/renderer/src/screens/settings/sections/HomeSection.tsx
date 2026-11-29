import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  HomeRowShape,
  LibraryView,
  Settings,
  StoppedItem,
  WatchingSortRuleSetting
} from '@shared/types'
import {
  DEFAULT_HOME_ORDER,
  DEFAULT_HOME_ROW_SHAPES,
  DEFAULT_WATCHING_SORT,
  HOME_ROW_LABELS,
  WATCHING_SORT_HINTS,
  WATCHING_SORT_LABELS,
  normalizeHiddenRows,
  normalizeHideWatchedRows,
  normalizeHomeOrder,
  normalizeHomeRowShapes,
  normalizeWatchingSort
} from '@shared/settings'
import { ErrorNote } from '../../../components/ui'
import { errorMessage } from '../../../lib/errors'
import { focusFirst } from '../../../nav/focus'
import { SettingRow } from '../primitives'

type HomeTab = 'shelves' | 'shows' | 'stopped' | 'rail'

const TABS: { id: HomeTab; label: string }[] = [
  { id: 'shelves', label: 'Shelves' },
  { id: 'shows', label: 'Your shows' },
  { id: 'stopped', label: 'Stopped' },
  { id: 'rail', label: 'Rail' }
]

export function HomeSection({
  settings,
  update,
  libraries,
  librariesLoading,
  librariesError,
  onDataChanged
}: {
  settings: Settings
  update: (next: Partial<Settings>) => void
  libraries: LibraryView[]
  librariesLoading: boolean
  librariesError: string | null
  onDataChanged?: () => void
}): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<HomeTab>('shelves')
  const [stopped, setStopped] = useState<StoppedItem[] | null>(null)
  const [stoppedError, setStoppedError] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<string | null>(null)
  const restoringRef = useRef(false)
  const order = normalizeHomeOrder(settings.homeOrder)
  const hidden = normalizeHiddenRows(settings.hiddenHomeRows)
  const hideWatched = normalizeHideWatchedRows(settings.hideWatchedRows)
  const shapes = normalizeHomeRowShapes(settings.homeRowShapes)
  const watchingSort = normalizeWatchingSort(settings.watchingSort)
  const railVisible = settings.railLibraries ?? libraries.map((library) => library.id)
  const shapeFor = (id: string): HomeRowShape =>
    shapes[id] ?? DEFAULT_HOME_ROW_SHAPES[id] ?? 'poster'

  useEffect(() => {
    let cancelled = false
    window.jellyfin.watching
      .stopped()
      .then((list) => {
        if (!cancelled) setStopped(list)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setStoppedError(errorMessage(reason, 'Could not load stopped items.'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useLayoutEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('.settings-detail__scroll')
    if (scroller) scroller.scrollTop = 0
  }, [tab])

  const moveRow = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= order.length) return
    const next = [...order]
    ;[next[index], next[target]] = [next[target], next[index]]
    void update({ homeOrder: next })
  }

  const toggleHidden = (id: string): void => {
    const next = hidden.includes(id) ? hidden.filter((row) => row !== id) : [...hidden, id]
    void update({ hiddenHomeRows: next })
  }

  const toggleHideWatched = (id: string): void => {
    const next = hideWatched.includes(id)
      ? hideWatched.filter((row) => row !== id)
      : [...hideWatched, id]
    void update({ hideWatchedRows: next })
  }

  const setShape = (id: string, shape: HomeRowShape): void => {
    void update({ homeRowShapes: { ...shapes, [id]: shape } })
  }

  const moveRule = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= watchingSort.length) return
    const next = [...watchingSort]
    ;[next[index], next[target]] = [next[target], next[index]]
    void update({ watchingSort: next })
  }

  const toggleRule = (rule: WatchingSortRuleSetting['rule']): void => {
    void update({
      watchingSort: watchingSort.map((item) =>
        item.rule === rule ? { ...item, enabled: !item.enabled } : item
      )
    })
  }

  const restore = async (entry: StoppedItem): Promise<void> => {
    if (restoringRef.current) return
    restoringRef.current = true
    setRestoring(entry.id)
    setStoppedError(null)
    try {
      await window.jellyfin.watching.resume(entry.id)
      const remaining = (stopped ?? []).filter((item) => item.id !== entry.id)
      setStopped(remaining)
      onDataChanged?.()
      window.setTimeout(() => {
        if (!root.current?.querySelector('[data-home-panel="stopped"]')) return
        if (remaining.length) {
          focusFirst('[data-stopped-shows] [data-focus]:not(:disabled)', root.current)
        } else {
          root.current.querySelector<HTMLElement>('[data-home-tab="stopped"]')?.focus()
        }
      }, 0)
    } catch (reason) {
      setStoppedError(errorMessage(reason, 'Could not restore that item.'))
    } finally {
      restoringRef.current = false
      setRestoring(null)
    }
  }

  const toggleLibrary = (library: LibraryView): void => {
    const next = railVisible.includes(library.id)
      ? railVisible.filter((id) => id !== library.id)
      : [...railVisible, library.id]
    void update({ railLibraries: next.length === libraries.length ? null : next })
  }

  return (
    <div ref={root}>
      <div className="tabs settings-home__tabs" data-focus-row role="tablist" aria-label="Home settings">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="tab"
            role="tab"
            id={`home-tab-${item.id}`}
            data-home-tab={item.id}
            data-focus
            data-active={tab === item.id ? 'true' : undefined}
            aria-selected={tab === item.id}
            aria-controls={tab === item.id ? `home-panel-${item.id}` : undefined}
            tabIndex={-1}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        className="settings-home__panel"
        role="tabpanel"
        id={`home-panel-${tab}`}
        data-home-panel={tab}
        aria-labelledby={`home-tab-${tab}`}
      >
        {tab === 'shelves' ? (
          <>
            <p className="settings__hint">
              Up and Down change the order. Hide removes a shelf from Home without removing it from
              this list; Show brings it back later. Hide watched omits cards the account has already
              marked watched. Poster and Landscape choose how that shelf draws its cards.
            </p>
            <div className="settings__order">
              {order.map((id, index) => {
                const isHidden = hidden.includes(id)
                return (
                  <SettingRow
                    key={id}
                    className={isHidden ? 'is-hidden' : undefined}
                    label={HOME_ROW_LABELS[id] ?? id}
                    state={isHidden ? 'Hidden' : undefined}
                  >
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      disabled={index === 0}
                      aria-label={`Move ${HOME_ROW_LABELS[id] ?? id} up`}
                      onClick={() => moveRow(index, -1)}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      disabled={index === order.length - 1}
                      aria-label={`Move ${HOME_ROW_LABELS[id] ?? id} down`}
                      onClick={() => moveRow(index, 1)}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      aria-label={`${isHidden ? 'Show' : 'Hide'} ${HOME_ROW_LABELS[id] ?? id}`}
                      onClick={() => toggleHidden(id)}
                    >
                      {isHidden ? 'Show' : 'Hide'}
                    </button>
                    {id !== 'media' ? (
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        data-active={hideWatched.includes(id) ? 'true' : undefined}
                        tabIndex={-1}
                        aria-pressed={hideWatched.includes(id)}
                        aria-label={`${
                          hideWatched.includes(id) ? 'Show' : 'Hide'
                        } watched items in ${HOME_ROW_LABELS[id] ?? id}`}
                        onClick={() => toggleHideWatched(id)}
                      >
                        {hideWatched.includes(id) ? 'Watched hidden' : 'Watched shown'}
                      </button>
                    ) : null}
                    {id !== 'media' ? (
                      <>
                        <button
                          type="button"
                          className="tab"
                          data-focus
                          data-active={shapeFor(id) === 'poster' ? 'true' : undefined}
                          tabIndex={-1}
                          aria-pressed={shapeFor(id) === 'poster'}
                          aria-label={`Use poster cards for ${HOME_ROW_LABELS[id] ?? id}`}
                          onClick={() => setShape(id, 'poster')}
                        >
                          Poster
                        </button>
                        <button
                          type="button"
                          className="tab"
                          data-focus
                          data-active={shapeFor(id) === 'landscape' ? 'true' : undefined}
                          tabIndex={-1}
                          aria-pressed={shapeFor(id) === 'landscape'}
                          aria-label={`Use landscape cards for ${HOME_ROW_LABELS[id] ?? id}`}
                          onClick={() => setShape(id, 'landscape')}
                        >
                          Landscape
                        </button>
                      </>
                    ) : null}
                  </SettingRow>
                )
              })}
            </div>
            <div className="button-row" data-focus-row>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                onClick={() =>
                  void update({
                    homeOrder: [...DEFAULT_HOME_ORDER],
                    hiddenHomeRows: [],
                    hideWatchedRows: [],
                    homeRowShapes: {},
                    watchingSort: DEFAULT_WATCHING_SORT.map((item) => ({ ...item }))
                  })
                }
              >
                Reset home
              </button>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!hidden.length}
                onClick={() => void update({ hiddenHomeRows: [] })}
              >
                Show all
              </button>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!hideWatched.length}
                onClick={() => void update({ hideWatchedRows: [] })}
              >
                Show watched everywhere
              </button>
            </div>
          </>
        ) : null}

        {tab === 'shows' ? (
          <>
            <p className="settings__hint">
              Rules are compared from top to bottom: the first rule that separates two shows decides
              their order. Ready-now and In-progress put those shows first; Last watched is newest
              first; Air date is soonest first; Title is A–Z. Turn a rule off to skip it. With no
              active rules, shows are alphabetical.
            </p>
            <div className="settings__order">
              {watchingSort.map((item, index) => {
                const label = WATCHING_SORT_LABELS[item.rule]
                return (
                  <SettingRow
                    key={item.rule}
                    className={item.enabled ? undefined : 'is-hidden'}
                    label={label}
                    state={item.enabled ? undefined : 'Off'}
                  >
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      disabled={index === 0}
                      aria-label={`Move ${label} up`}
                      onClick={() => moveRule(index, -1)}
                    >
                      Up
                    </button>
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      disabled={index === watchingSort.length - 1}
                      aria-label={`Move ${label} down`}
                      onClick={() => moveRule(index, 1)}
                    >
                      Down
                    </button>
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      data-active={item.enabled ? 'true' : undefined}
                      tabIndex={-1}
                      aria-pressed={item.enabled}
                      aria-label={`Turn ${item.enabled ? 'off' : 'on'} ${label}`}
                      title={WATCHING_SORT_HINTS[item.rule]}
                      onClick={() => toggleRule(item.rule)}
                    >
                      {item.enabled ? 'On' : 'Off'}
                    </button>
                  </SettingRow>
                )
              })}
            </div>
          </>
        ) : null}

        {tab === 'stopped' ? (
          <>
            <p className="settings__hint">
              Series you stopped and movies you abandoned. Restoring a series brings it back to Your
              shows; restoring a movie brings it back to Continue watching with its progress intact.
              Jellyfin does not store this; it belongs to this account on this device.
            </p>
            {stopped?.length ? (
              <div className="settings__order" data-stopped-shows>
                {stopped.map((entry) => (
                  <SettingRow
                    key={entry.id}
                    label={entry.title}
                    state={entry.kind === 'movie' ? 'Movie' : 'Series'}
                  >
                    <button
                      type="button"
                      className="tab"
                      data-focus
                      tabIndex={-1}
                      disabled={restoring === entry.id}
                      aria-label={`Restore ${entry.title} to ${
                        entry.kind === 'movie' ? 'Continue watching' : 'Your shows'
                      }`}
                      onClick={() => void restore(entry)}
                    >
                      {restoring === entry.id ? 'Restoring…' : 'Restore'}
                    </button>
                  </SettingRow>
                ))}
              </div>
            ) : stoppedError ? null : stopped === null ? (
              <p className="settings__hint">Loading stopped items…</p>
            ) : (
              <p className="settings__hint">Nothing stopped.</p>
            )}
            {stoppedError ? <ErrorNote>{stoppedError}</ErrorNote> : null}
          </>
        ) : null}

        {tab === 'rail' ? (
          <>
            <p className="settings__hint">
              Choose which Jellyfin libraries get their own entry in the left menu. All libraries
              are shown by default.
            </p>
            {librariesError ? <ErrorNote>{librariesError}</ErrorNote> : null}
            {librariesLoading ? <p className="settings__hint">Loading libraries…</p> : null}
            {!librariesLoading && !librariesError && !libraries.length ? (
              <p className="settings__hint">No libraries are visible to this account.</p>
            ) : null}
            {libraries.length ? (
              <div className="tabs" data-focus-row>
                <button
                  type="button"
                  className="tab"
                  data-focus
                  data-active={settings.railLibraries === null ? 'true' : undefined}
                  tabIndex={-1}
                  aria-pressed={settings.railLibraries === null}
                  onClick={() => void update({ railLibraries: null })}
                >
                  All libraries
                </button>
                {libraries.map((library) => (
                  <button
                    key={library.id}
                    type="button"
                    className="tab"
                    data-focus
                    data-active={railVisible.includes(library.id) ? 'true' : undefined}
                    tabIndex={-1}
                    aria-pressed={railVisible.includes(library.id)}
                    onClick={() => toggleLibrary(library)}
                  >
                    {library.name}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <p className="settings__hint">
        Stopped shows are kept for this Jellyfin account on this device. The rest of the Home layout
        is stored on this device.
      </p>
    </div>
  )
}
