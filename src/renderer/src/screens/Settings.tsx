import { useLayoutEffect, useRef, useState } from 'react'
import type { LibraryView, SessionInfo, Settings } from '@shared/types'
import { useAsync } from '../lib/useAsync'
import { focusFirst } from '../nav/focus'
import { ScreenScroll } from '../components/ScreenScroll'
import { ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'

const BITRATES = [
  { value: 4_000_000, label: '4 Mbps' },
  { value: 8_000_000, label: '8 Mbps' },
  { value: 12_000_000, label: '12 Mbps' },
  { value: 20_000_000, label: '20 Mbps' },
  { value: 40_000_000, label: '40 Mbps' },
  { value: 80_000_000, label: '80 Mbps' }
]

export function SettingsScreen({
  session,
  onSignOut,
  onSettingsChanged,
  onManageHome
}: {
  session: SessionInfo
  onSignOut: () => void
  onSettingsChanged?: (settings: Settings) => void
  onManageHome: () => void
}): React.JSX.Element {
  const { data, error } = useAsync(() => window.jellyfin.settings.get(), [])
  const libraries = useAsync(() => window.jellyfin.catalog.browse(), [])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [version, setVersion] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    void window.jellyfin.app.version().then(setVersion).catch(() => {})
  }, [])

  const current = settings ?? data
  const libraryList = libraries.data?.libraries ?? []
  const railVisible = current?.railLibraries ?? libraryList.map((library) => library.id)

  useLayoutEffect(() => {
    if (!current || !root.current) return
    if (root.current.querySelector('.is-focused')) return
    focusFirst('.tab:not(:disabled), [data-focus]:not(:disabled)', root.current)
  }, [current])

  const update = async (next: Partial<Settings>): Promise<void> => {
    if (!current) return
    const merged = { ...current, ...next }
    setSettings(merged)
    setSaveError(null)
    try {
      const saved = await window.jellyfin.settings.set(next)
      setSettings(saved)
      onSettingsChanged?.(saved)
    } catch (reason) {
      setSaveError(errorMessage(reason, 'Could not save settings.'))
    }
  }

  const toggleLibrary = (library: LibraryView): void => {
    const next = railVisible.includes(library.id)
      ? railVisible.filter((id) => id !== library.id)
      : [...railVisible, library.id]
    void update({
      railLibraries: next.length === libraryList.length ? null : next
    })
  }

  return (
    <div className="screen screen--split" ref={root}>
      <header className="browse__head">
        <h1 className="browse__title">Settings</h1>
        <p className="browse__sub">{session.user ? `${session.user.name} · ${session.server?.name}` : 'Jellyfin TV'}</p>
      </header>
      <ScreenScroll>
        <div className="settings">
          <section className="settings__section">
            <h2 className="settings__title">Playback</h2>
            <p className="settings__label">Maximum streaming bitrate</p>
            <div className="tabs" data-focus-row>
              {BITRATES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`tab${current?.maxBitrate === option.value ? ' is-active' : ''}`}
                  data-focus
                  tabIndex={-1}
                  disabled={!current}
                  onClick={() => void update({ maxBitrate: option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="settings__hint">
              Higher bitrates look better when the server and network can keep up. The player still
              falls back to direct play when it can.
            </p>
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Next episode</h2>
            <div className="tabs" data-focus-row>
              <button
                type="button"
                className={`tab${current?.autoplayNext ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                disabled={!current}
                onClick={() => void update({ autoplayNext: true })}
              >
                Autoplay
              </button>
              <button
                type="button"
                className={`tab${current && !current.autoplayNext ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                disabled={!current}
                onClick={() => void update({ autoplayNext: false })}
              >
                Ask first
              </button>
            </div>
            <p className="settings__hint">
              The Up Next card appears in the last 15 seconds. With Autoplay, the next episode starts
              when this one ends unless you press Back.
            </p>
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Home</h2>
            <p className="settings__hint">
              Choose which shelves appear on Home, their order, and which ones are hidden until you
              bring them back.
            </p>
            <div className="button-row" data-focus-row>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!current}
                onClick={onManageHome}
              >
                Manage Home
              </button>
            </div>
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Libraries in the rail</h2>
            <p className="settings__hint">
              Choose which Jellyfin libraries get their own entry in the left menu. All libraries
              are shown by default.
            </p>
            <div className="tabs" data-focus-row>
              <button
                type="button"
                className={`tab${current?.railLibraries === null ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                disabled={!current}
                onClick={() => void update({ railLibraries: null })}
              >
                All libraries
              </button>
              {libraryList.map((library) => (
                <button
                  key={library.id}
                  type="button"
                  className={`tab${railVisible.includes(library.id) ? ' is-active' : ''}`}
                  data-focus
                  tabIndex={-1}
                  disabled={!current}
                  aria-pressed={railVisible.includes(library.id)}
                  onClick={() => toggleLibrary(library)}
                >
                  {library.name}
                </button>
              ))}
            </div>
            {!libraryList.length ? (
              <p className="settings__hint">No libraries are visible to this account.</p>
            ) : null}
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Account</h2>
            <p className="settings__hint">
              {session.user?.name ?? 'No user'} on {session.server?.name ?? 'no server'}.
            </p>
            <div className="tabs" data-focus-row>
              <button type="button" className="tab" data-focus tabIndex={-1} onClick={onSignOut}>
                Sign out
              </button>
            </div>
          </section>

          <section className="settings__section">
            <h2 className="settings__title">About</h2>
            <p className="settings__hint">
              Jellyfin TV {version ? `v${version}` : ''} · unofficial client ·{' '}
              {session.server ? `${session.server.name} ${session.server.version}` : ''}
            </p>
            <p className="settings__hint">
              Signs in with your own server. No artwork or media is bundled.
            </p>
          </section>

          {error ? <ErrorNote>{errorMessage(error)}</ErrorNote> : null}
          {saveError ? <ErrorNote>{saveError}</ErrorNote> : null}
        </div>
      </ScreenScroll>
    </div>
  )
}
