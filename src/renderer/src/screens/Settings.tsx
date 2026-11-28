import { useLayoutEffect, useRef, useState } from 'react'
import type { LibraryView, SessionInfo, Settings } from '@shared/types'
import {
  BITRATE_OPTIONS,
  COMMON_LANGUAGES,
  languageLabel
} from '@shared/settings'
import { useAsync } from '../lib/useAsync'
import { detectHdr } from '../lib/hdr'
import { focusFirst, getFocused, setFocused } from '../nav/focus'
import { ScreenScroll } from '../components/ScreenScroll'
import { ErrorNote } from '../components/ui'
import { errorMessage } from '../lib/errors'

export function SettingsScreen({
  session,
  onSettingsChanged,
  onManageHome,
  onLicences
}: {
  session: SessionInfo
  onSettingsChanged?: (settings: Settings) => void
  onManageHome: () => void
  onLicences: () => void
}): React.JSX.Element {
  const { data, error } = useAsync(() => window.jellyfin.settings.get(), [])
  const libraries = useAsync(() => window.jellyfin.catalog.browse(), [])
  const display = useAsync(() => window.jellyfin.app.displayInfo(), [])
  const native = useAsync(() => window.jellyfin.native.status(), [])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanMessage, setScanMessage] = useState<string | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [refreshingMetadata, setRefreshingMetadata] = useState(false)
  const [metadataMessage, setMetadataMessage] = useState<string | null>(null)
  const [metadataError, setMetadataError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<string | null>(null)
  const focusedOnce = useRef(false)
  const localHdr = detectHdr()
  const hdr = display.data ?? {
    hdr: localHdr.supported,
    colorDepth: localHdr.colorDepth,
    depthPerComponent: 0,
    colorSpace: '',
    summary: localHdr.summary
  }
  const hdrSupported = hdr.hdr || localHdr.supported

  const current = settings ?? data
  const libraryList = libraries.data?.libraries ?? []
  const railVisible = current?.railLibraries ?? libraryList.map((library) => library.id)
  const audioLanguages = current?.preferredAudioLanguages ?? []
  const subtitleLanguages = current?.preferredSubtitleLanguages ?? []
  const addableAudio = COMMON_LANGUAGES.filter(
    (language) => !audioLanguages.includes(language.code)
  )
  const addableSubtitles = COMMON_LANGUAGES.filter(
    (language) => !subtitleLanguages.some((preference) => preference.language === language.code)
  )

  useLayoutEffect(() => {
    if (!current || !root.current || pendingFocus.current) return
    if (focusedOnce.current) return
    if (root.current.querySelector('.is-focused')) {
      focusedOnce.current = true
      return
    }
    focusFirst('.tab:not(:disabled), [data-focus]:not(:disabled)', root.current)
    focusedOnce.current = true
  }, [current])

  useLayoutEffect(() => {
    if (!current || !root.current) return
    const id = pendingFocus.current
    if (id) {
      pendingFocus.current = null
      const target = root.current.querySelector<HTMLElement>(`[data-focus-id="${id}"]`)
      if (target) {
        setFocused(target, false)
        return
      }
    }
    // React rewrites className when a control becomes active; that drops the
    // focus ring. Put it back on the control the viewer is still on.
    const focused = getFocused()
    if (focused?.isConnected && root.current.contains(focused)) {
      setFocused(focused, false)
    }
  }, [settings])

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

  const scanLibraries = async (): Promise<void> => {
    setScanning(true)
    setScanError(null)
    setScanMessage(null)
    try {
      const result = await window.jellyfin.library.scan()
      if (result.started) setScanMessage(result.message)
      else setScanError(result.message)
    } catch (reason) {
      setScanError(errorMessage(reason, 'Could not start the library scan.'))
    } finally {
      setScanning(false)
    }
  }

  const refreshMetadata = async (): Promise<void> => {
    setRefreshingMetadata(true)
    setMetadataError(null)
    setMetadataMessage(null)
    try {
      const result = await window.jellyfin.library.refreshMetadata()
      if (result.started) setMetadataMessage(result.message)
      else setMetadataError(result.message)
    } catch (reason) {
      setMetadataError(errorMessage(reason, 'Could not start the metadata refresh.'))
    } finally {
      setRefreshingMetadata(false)
    }
  }

  const moveAudio = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= audioLanguages.length) return
    const next = [...audioLanguages]
    ;[next[index], next[target]] = [next[target], next[index]]
    void update({ preferredAudioLanguages: next })
  }

  const addAudio = (code: string): void => {
    pendingFocus.current = `audio-${code}`
    void update({ preferredAudioLanguages: [...audioLanguages, code] })
  }

  const removeAudio = (code: string): void => {
    const index = audioLanguages.indexOf(code)
    const remaining = audioLanguages.filter((language) => language !== code)
    const next = remaining[Math.min(index, remaining.length - 1)]
    pendingFocus.current = next ? `audio-${next}` : `add-audio-${code}`
    void update({ preferredAudioLanguages: remaining })
  }

  const moveSubtitle = (index: number, delta: number): void => {
    const target = index + delta
    if (target < 0 || target >= subtitleLanguages.length) return
    const next = [...subtitleLanguages]
    ;[next[index], next[target]] = [next[target], next[index]]
    void update({ preferredSubtitleLanguages: next })
  }

  const addSubtitle = (code: string): void => {
    pendingFocus.current = `subtitle-${code}`
    void update({
      preferredSubtitleLanguages: [...subtitleLanguages, { language: code, show: true }]
    })
  }

  const removeSubtitle = (code: string): void => {
    const index = subtitleLanguages.findIndex((preference) => preference.language === code)
    const remaining = subtitleLanguages.filter(
      (preference) => preference.language !== code
    )
    const next = remaining[Math.min(index, remaining.length - 1)]
    pendingFocus.current = next
      ? `subtitle-${next.language}`
      : `add-subtitle-${code}`
    void update({ preferredSubtitleLanguages: remaining })
  }

  const toggleSubtitle = (code: string): void => {
    void update({
      preferredSubtitleLanguages: subtitleLanguages.map((preference) =>
        preference.language === code ? { ...preference, show: !preference.show } : preference
      )
    })
  }

  return (
    <div className="screen screen--split" ref={root}>
      <header className="browse__head">
        <h1 className="browse__title">Settings</h1>
        <p className="browse__sub">
          {session.user ? `${session.user.name} · ${session.server?.name}` : 'Jellyfin TV'}
        </p>
      </header>
      <ScreenScroll>
        <div className="settings">
          <section className="settings__section">
            <h2 className="settings__title">Playback</h2>
            <p className="settings__label">Maximum streaming bitrate</p>
            <div className="tabs" data-focus-row>
              {BITRATE_OPTIONS.map((option) => (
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
              No limit removes the bitrate cap. The server can still transcode for codecs, HDR or
              subtitles. In the player, Auto uses this limit; a chosen value overrides it for that
              playback.
            </p>
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Audio language</h2>
            <p className="settings__hint">
              Tracks are tried in this order. The first language available on the item wins; if
              none match, the server&apos;s default audio track is used.
            </p>
            {audioLanguages.length ? (
              <div className="settings__order">
                {audioLanguages.map((code, index) => (
                  <div className="settings-row" key={code}>
                    <span className="settings-row__label">{languageLabel(code)}</span>
                    <div className="settings-row__actions" data-focus-row>
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        tabIndex={-1}
                        disabled={index === 0}
                        aria-label={`Move ${languageLabel(code)} up`}
                        onClick={() => moveAudio(index, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        tabIndex={-1}
                        disabled={index === audioLanguages.length - 1}
                        aria-label={`Move ${languageLabel(code)} down`}
                        onClick={() => moveAudio(index, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        data-focus-id={`audio-${code}`}
                        tabIndex={-1}
                        aria-label={`Remove ${languageLabel(code)}`}
                        onClick={() => removeAudio(code)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="settings__hint">No preference: the server&apos;s default track is used.</p>
            )}
            {addableAudio.length ? (
              <>
                <p className="settings__label">Add a language</p>
                <div className="tabs" data-focus-row>
                  {addableAudio.map((language) => (
                    <button
                      key={language.code}
                      type="button"
                      className="tab"
                      data-focus
                      data-focus-id={`add-audio-${language.code}`}
                      tabIndex={-1}
                      disabled={!current}
                      onClick={() => addAudio(language.code)}
                    >
                      {language.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Subtitles</h2>
            <p className="settings__hint">
              Order is precedence. Only languages marked On turn subtitles on automatically when
              the item has them; if none match, subtitles stay off. With no languages configured,
              the server&apos;s default subtitle track is used.
            </p>
            {subtitleLanguages.length ? (
              <div className="settings__order">
                {subtitleLanguages.map((preference, index) => (
                  <div className="settings-row" key={preference.language}>
                    <span className="settings-row__label">
                      {languageLabel(preference.language)}
                      <span className="settings-row__state">
                        {preference.show ? 'Default on' : 'Default off'}
                      </span>
                    </span>
                    <div className="settings-row__actions" data-focus-row>
                      <button
                        type="button"
                        className={`tab${preference.show ? ' is-active' : ''}`}
                        data-focus
                        data-focus-id={`subtitle-${preference.language}`}
                        tabIndex={-1}
                        aria-pressed={preference.show}
                        aria-label={`${preference.show ? 'Disable' : 'Enable'} ${languageLabel(
                          preference.language
                        )} by default`}
                        onClick={() => toggleSubtitle(preference.language)}
                      >
                        {preference.show ? 'On' : 'Off'}
                      </button>
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        tabIndex={-1}
                        disabled={index === 0}
                        aria-label={`Move ${languageLabel(preference.language)} up`}
                        onClick={() => moveSubtitle(index, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        tabIndex={-1}
                        disabled={index === subtitleLanguages.length - 1}
                        aria-label={`Move ${languageLabel(preference.language)} down`}
                        onClick={() => moveSubtitle(index, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="tab"
                        data-focus
                        tabIndex={-1}
                        aria-label={`Remove ${languageLabel(preference.language)}`}
                        onClick={() => removeSubtitle(preference.language)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="settings__hint">
                No preference: the server&apos;s default subtitle track is used.
              </p>
            )}
            {addableSubtitles.length ? (
              <>
                <p className="settings__label">Add a language</p>
                <div className="tabs" data-focus-row>
                  {addableSubtitles.map((language) => (
                    <button
                      key={language.code}
                      type="button"
                      className="tab"
                      data-focus
                      data-focus-id={`add-subtitle-${language.code}`}
                      tabIndex={-1}
                      disabled={!current}
                      onClick={() => addSubtitle(language.code)}
                    >
                      {language.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Playback engine</h2>
            <div className="tabs" data-focus-row>
              <button
                type="button"
                className={`tab${current?.playerEngine === 'web' ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                aria-pressed={current?.playerEngine === 'web'}
                disabled={!current}
                onClick={() => void update({ playerEngine: 'web' })}
              >
                Web (default)
              </button>
              <button
                type="button"
                className={`tab${current?.playerEngine === 'mpv' ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                aria-pressed={current?.playerEngine === 'mpv'}
                disabled={!current || !native.data?.available}
                onClick={() => {
                  void update({ playerEngine: 'mpv' })
                  void window.jellyfin.native.prewarm()
                }}
              >
                Native (mpv)
              </button>
            </div>
            <p className="settings__hint">
              Native playback is experimental. It is the only path that can show HDR on a TV in
              SteamOS Game Mode, since Electron renders SDR; Game Mode and Steam Deck support are
              still being validated. Web remains the default.
            </p>
            {native.data?.available ? (
              <p className="settings__hint">
                mpv {native.data.version ?? 'unknown version'} ·{' '}
                {native.data.path ?? 'unknown path'} ·{' '}
                {native.data.prewarmed ? 'prewarmed' : 'not prewarmed'}
              </p>
            ) : native.data ? (
              <p className="settings__hint">
                {native.data.reason ?? 'mpv is not available.'} This build may omit the bundled
                engine; install io.mpv.Mpv with Flatpak or set JELLYFIN_MPV_PATH.
              </p>
            ) : native.error ? (
              <p className="settings__hint">Could not check the native player: {native.error}</p>
            ) : (
              <p className="settings__hint">Checking the native player…</p>
            )}
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Display</h2>
            <div className="settings-row">
              <span className="settings-row__label">
                HDR
                <span
                  className={`settings-row__state${
                    current?.hdrMode !== 'off' && (current?.hdrMode === 'force' || hdrSupported)
                      ? ' is-on'
                      : ''
                  }`}
                >
                  {current?.hdrMode === 'off'
                    ? 'Off'
                    : current?.hdrMode === 'force'
                      ? 'Forced'
                      : hdrSupported
                        ? 'Detected'
                        : 'Not detected'}
                </span>
              </span>
              <span className="settings__hint">{hdr.summary}</span>
            </div>
            <p className="settings__hint">
              {current?.hdrMode === 'force'
                ? 'Force HDR is on. HDR sources are advertised even though this display reports SDR; check the TV indicator on the next playback.'
                : hdrSupported
                  ? 'This display reports high dynamic range. HDR10 and HLG sources can direct play when the codecs support them.'
                  : 'This display reports standard dynamic range. HDR sources are converted to SDR unless you force HDR below.'}
            </p>
            <div className="tabs" data-focus-row>
              <button
                type="button"
                className={`tab${current?.hdrMode === 'auto' ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                aria-pressed={current?.hdrMode === 'auto'}
                disabled={!current}
                onClick={() => void update({ hdrMode: 'auto' })}
              >
                Auto
              </button>
              <button
                type="button"
                className={`tab${current?.hdrMode === 'force' ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                aria-pressed={current?.hdrMode === 'force'}
                disabled={!current}
                onClick={() => void update({ hdrMode: 'force' })}
              >
                Force HDR
              </button>
              <button
                type="button"
                className={`tab${current?.hdrMode === 'off' ? ' is-active' : ''}`}
                data-focus
                tabIndex={-1}
                aria-pressed={current?.hdrMode === 'off'}
                disabled={!current}
                onClick={() => void update({ hdrMode: 'off' })}
              >
                Off
              </button>
            </div>
            <p className="settings__hint">
              Force HDR advertises HDR even when Electron reports SDR. Use it on SteamOS Game Mode
              if the TV shows HDR but the app does not detect it. Confirm with the TV&apos;s HDR
              indicator: Chromium may still render an SDR image even when the server sends HDR.
            </p>
            {!hdrSupported ? (
              <div className="settings__diagnostics">
                <p className="settings__label">Detection details</p>
                <p className="settings__hint">
                  Electron {hdr.electron ?? 'unknown'} · Chromium {hdr.chromium ?? 'unknown'} ·{' '}
                  {hdr.sessionType || 'unknown session'}
                  {hdr.wayland ? ' · Wayland display present' : ' · no Wayland display'}
                  {hdr.x11 ? ' · X11 display present' : ' · no X11 display'} · ozone{' '}
                  {hdr.ozonePlatform || 'unknown'}
                </p>
                <p className="settings__hint">
                  Electron display: {hdr.colorDepth || 0}-bit
                  {hdr.depthPerComponent ? `, ${hdr.depthPerComponent} bits/component` : ''}
                  {hdr.colorSpace ? `, ${hdr.colorSpace}` : ', no colour space reported'}.
                </p>
                <p className="settings__hint">
                  Chromium: dynamic-range {localHdr.dynamicRange ? 'high' : 'standard'} · video{' '}
                  {localHdr.videoDynamicRange ? 'high' : 'standard'} · gamut {localHdr.colorGamut}.
                </p>
                {hdr.wayland && hdr.x11 ? (
                  <p className="settings__hint">
                    Both Wayland and X11 are present. Electron may be running through XWayland,
                    which does not carry the compositor&apos;s HDR state.
                  </p>
                ) : null}
              </div>
            ) : null}
            <p className="settings__hint">Takes effect on the next playback.</p>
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
              Choose which shelves appear on Home, their order, which ones stay hidden, and which
              ones omit watched cards.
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
            <h2 className="settings__title">Library maintenance</h2>
            <p className="settings__hint">
              Ask Jellyfin to rescan all libraries. The server removes items whose files are gone
              when the scan finishes. This needs a Jellyfin administrator account; the client cannot
              inspect the server&apos;s filesystem itself.
            </p>
            <div className="button-row" data-focus-row>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!current || scanning || refreshingMetadata}
                aria-busy={scanning}
                onClick={() => void scanLibraries()}
              >
                {scanning ? 'Starting scan…' : 'Scan libraries'}
              </button>
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={!current || scanning || refreshingMetadata}
                aria-busy={refreshingMetadata}
                onClick={() => void refreshMetadata()}
              >
                {refreshingMetadata ? 'Starting refresh…' : 'Refresh metadata'}
              </button>
            </div>
            <p className="settings__hint">
              Refresh metadata is separate from a scan. It re-fetches metadata and replaces existing
              images from the provider for every library, which can take several minutes and may
              overwrite custom images. For a single series, Jellyfin&apos;s dashboard is more
              targeted.
            </p>
            {scanMessage ? <p className="settings__hint">{scanMessage}</p> : null}
            {metadataMessage ? <p className="settings__hint">{metadataMessage}</p> : null}
            {scanError ? <ErrorNote>{scanError}</ErrorNote> : null}
            {metadataError ? <ErrorNote>{metadataError}</ErrorNote> : null}
          </section>

          <section className="settings__section">
            <h2 className="settings__title">Account</h2>
            <p className="settings__hint">
              {session.user?.name ?? 'No user'} on {session.server?.name ?? 'no server'}. Sign out
              is in the left menu.
            </p>
          </section>

          <section className="settings__section">
            <h2 className="settings__title">About</h2>
            <p className="settings__hint">
              Jellyfin TV is an unofficial, MIT-licensed client. The bundled mpv engine is
              GPLv2-or-later with an LGPL FFmpeg; its notices, sources and every licence text are
              listed here.
            </p>
            <div className="tabs" data-focus-row>
              <button type="button" className="tab" data-focus tabIndex={-1} onClick={onLicences}>
                Licences and notices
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
