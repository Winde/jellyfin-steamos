import { useEffect, useRef, useState } from 'react'
import { errorMessage } from '../lib/errors'
import { setFocused } from '../nav/focus'

/**
 * A scrollable view of THIRD-PARTY-NOTICES.md and every licence text. It owns
 * the whole screen so the GPL terms are readable on a TV, not buried beside
 * the executable: focusing the pane lets the d-pad scroll it, while Back closes
 * the dialog the way it closes every other one.
 */
export function LicencesDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const pane = useRef<HTMLDivElement>(null)
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.jellyfin.app
      .licences()
      .then((body) => {
        if (!cancelled) setText(body)
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(errorMessage(reason))
      })
    return () => {
      cancelled = true
    }
  }, [])

  // The first press should scroll, not move focus to the dismiss button.
  useEffect(() => {
    if (pane.current) setFocused(pane.current)
  }, [])

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog dialog--licences"
        role="dialog"
        aria-modal="true"
        aria-label="Licences"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="dialog__title">Licences</h2>
        <p className="dialog__message">
          Jellyfin TV is MIT-licensed. The bundled mpv is GPLv2-or-later with an LGPL FFmpeg; every
          component and its terms follow below.
        </p>
        <div
          className="dialog__licences"
          data-focus
          tabIndex={-1}
          ref={pane}
          aria-label="Licence texts"
        >
          {text ? (
            <pre>{text}</pre>
          ) : (
            <p className="dialog__notes-status">{error ?? 'Loading…'}</p>
          )}
        </div>
        <div className="dialog__actions">
          <button type="button" className="button button--primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
