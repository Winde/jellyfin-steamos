import { useLayoutEffect, useRef, useState } from 'react'
import type { HomeRowShape, Settings } from '@shared/types'
import {
  DEFAULT_HOME_ORDER,
  DEFAULT_HOME_ROW_SHAPES,
  HOME_ROW_LABELS,
  normalizeHiddenRows,
  normalizeHideWatchedRows,
  normalizeHomeOrder,
  normalizeHomeRowShapes
} from '@shared/settings'
import { useAsync } from '../lib/useAsync'
import { focusFirst } from '../nav/focus'
import { ScreenScroll } from '../components/ScreenScroll'
import { ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'

export function ManageHome({
  onSettingsChanged
}: {
  onSettingsChanged: (settings: Settings) => void
}): React.JSX.Element {
  const { data, error } = useAsync(() => window.jellyfin.settings.get(), [])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const current = settings ?? data
  const order = normalizeHomeOrder(current?.homeOrder)
  const hidden = normalizeHiddenRows(current?.hiddenHomeRows)
  const hideWatched = normalizeHideWatchedRows(current?.hideWatchedRows)
  const shapes = normalizeHomeRowShapes(current?.homeRowShapes)
  const shapeFor = (id: string): HomeRowShape => shapes[id] ?? DEFAULT_HOME_ROW_SHAPES[id] ?? 'poster'

  useLayoutEffect(() => {
    if (!current || !root.current) return
    if (root.current.querySelector('.is-focused')) return
    focusFirst('.settings-row__actions .tab:not(:disabled)', root.current)
  }, [current])

  const update = async (next: Partial<Settings>): Promise<void> => {
    if (!current) return
    setSettings({ ...current, ...next })
    setSaveError(null)
    try {
      const saved = await window.jellyfin.settings.set(next)
      setSettings(saved)
      onSettingsChanged(saved)
    } catch (reason) {
      setSaveError(errorMessage(reason, 'Could not save the Home layout.'))
    }
  }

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

  return (
    <div className="screen screen--split" ref={root}>
      <header className="browse__head">
        <h1 className="browse__title">Manage Home</h1>
        <p className="browse__sub">
          Choose the shelves on Home, their order, which ones stay hidden until you bring them
          back, and which ones omit watched cards.
        </p>
      </header>
      <ScreenScroll>
        <div className="settings">
          <section className="settings__section">
            <h2 className="settings__title">Shelves</h2>
            <p className="settings__hint">
              Up and Down change the order. Hide removes a shelf from Home without removing it from
              this list; Show brings it back later. Hide watched omits cards the account has already
              marked watched. Poster and Landscape choose how that shelf draws its cards.
            </p>
            <div className="settings__order">
              {order.map((id, index) => {
                const isHidden = hidden.includes(id)
                return (
                  <div className={`settings-row${isHidden ? ' is-hidden' : ''}`} key={id}>
                    <span className="settings-row__label">
                      {HOME_ROW_LABELS[id] ?? id}
                      {isHidden ? <span className="settings-row__state">Hidden</span> : null}
                    </span>
                    <div className="settings-row__actions" data-focus-row>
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
                        className={`tab${isHidden ? '' : ' is-active'}`}
                        data-focus
                        tabIndex={-1}
                        aria-pressed={!isHidden}
                        aria-label={`${isHidden ? 'Show' : 'Hide'} ${HOME_ROW_LABELS[id] ?? id}`}
                        onClick={() => toggleHidden(id)}
                      >
                        {isHidden ? 'Show' : 'Hide'}
                      </button>
                      {id !== 'media' ? (
                        <button
                          type="button"
                          className={`tab${hideWatched.includes(id) ? ' is-active' : ''}`}
                          data-focus
                          tabIndex={-1}
                          aria-pressed={hideWatched.includes(id)}
                          aria-label={`${
                            hideWatched.includes(id) ? 'Show' : 'Hide'
                          } watched items in ${HOME_ROW_LABELS[id] ?? id}`}
                          onClick={() => toggleHideWatched(id)}
                        >
                          {hideWatched.includes(id) ? 'Show watched' : 'Hide watched'}
                        </button>
                      ) : null}
                      {id !== 'media' ? (
                        <>
                          <button
                            type="button"
                            className={`tab${shapeFor(id) === 'poster' ? ' is-active' : ''}`}
                            data-focus
                            tabIndex={-1}
                            aria-pressed={shapeFor(id) === 'poster'}
                            aria-label={`Use poster cards for ${HOME_ROW_LABELS[id] ?? id}`}
                            onClick={() => setShape(id, 'poster')}
                          >
                            Poster
                          </button>
                          <button
                            type="button"
                            className={`tab${shapeFor(id) === 'landscape' ? ' is-active' : ''}`}
                            data-focus
                            tabIndex={-1}
                            aria-pressed={shapeFor(id) === 'landscape'}
                            aria-label={`Use landscape cards for ${HOME_ROW_LABELS[id] ?? id}`}
                            onClick={() => setShape(id, 'landscape')}
                          >
                            Landscape
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="button-row" data-focus-row>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!current}
                onClick={() =>
                  void update({
                    homeOrder: [...DEFAULT_HOME_ORDER],
                    hiddenHomeRows: [],
                    hideWatchedRows: [],
                    homeRowShapes: {}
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
                disabled={!current || !hidden.length}
                onClick={() => void update({ hiddenHomeRows: [] })}
              >
                Show all
              </button>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!current || !hideWatched.length}
                onClick={() => void update({ hideWatchedRows: [] })}
              >
                Show watched everywhere
              </button>
            </div>
          </section>

          {error ? <ErrorNote>{errorMessage(error)}</ErrorNote> : null}
          {saveError ? <ErrorNote>{saveError}</ErrorNote> : null}
        </div>
      </ScreenScroll>
    </div>
  )
}
