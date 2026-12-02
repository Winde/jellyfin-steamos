import { useLayoutEffect, useRef, useState } from 'react'
import type { SessionInfo } from '@shared/types'
import { ErrorNote } from '../../../components/ui'
import { errorMessage } from '../../../lib/errors'
import { focusFirst, setFocused } from '../../../nav/focus'

type ServerAction = 'scan' | 'refresh'
type ConfirmAction = ServerAction | null

const COPY: Record<ServerAction, { label: string; confirmTitle: string; confirmBody: string }> = {
  scan: {
    label: 'Scan libraries',
    confirmTitle: 'Scan every library?',
    confirmBody:
      'Jellyfin checks the server’s files and removes items whose files are gone. This affects every user and can take a while.'
  },
  refresh: {
    label: 'Refresh metadata',
    confirmTitle: 'Refresh metadata for every library?',
    confirmBody:
      'This re-fetches metadata and replaces existing images from the provider, which can overwrite custom artwork. It can take several minutes and affects every user.'
  }
}

export function ServerSection({
  session,
  refreshingContent = false,
  onRefreshContent
}: {
  session: SessionInfo
  refreshingContent?: boolean
  onRefreshContent?: () => void
}): React.JSX.Element {
  const [confirming, setConfirming] = useState<ConfirmAction>(null)
  const [busy, setBusy] = useState<ServerAction | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const confirmRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const running = useRef(false)
  const isAdministrator = session.user?.isAdministrator === true

  useLayoutEffect(() => {
    if (confirming && confirmRef.current) focusFirst(undefined, confirmRef.current)
  }, [confirming])

  useLayoutEffect(() => {
    if (confirming !== null) return
    const target = returnFocus.current
    if (!target) return
    if (!target.isConnected) {
      returnFocus.current = null
      return
    }
    if (target.matches(':disabled')) return
    returnFocus.current = null
    setFocused(target, false)
  }, [confirming, busy])

  const open = (action: ServerAction, trigger: HTMLElement): void => {
    returnFocus.current = trigger
    setConfirming(action)
    setMessage(null)
    setError(null)
  }

  const cancel = (): void => {
    setConfirming(null)
  }

  const run = async (action: ServerAction): Promise<void> => {
    if (running.current) return
    running.current = true
    setConfirming(null)
    setBusy(action)
    setMessage(null)
    setError(null)
    try {
      const result =
        action === 'scan'
          ? await window.jellyfin.library.scan()
          : await window.jellyfin.library.refreshMetadata()
      if (result.started) setMessage(result.message)
      else setError(result.message)
    } catch (reason) {
      setError(
        errorMessage(
          reason,
          action === 'scan'
            ? 'Could not start the library scan.'
            : 'Could not start the metadata refresh.'
        )
      )
    } finally {
      running.current = false
      setBusy(null)
    }
  }

  return (
    <div>
      <p className="settings__hint">
        Refresh content re-reads Home, Browse, Favourites and the library list from this device.
        Use it when a server change has not arrived by itself.
      </p>
      <div className="button-row" data-focus-row>
        <button
          type="button"
          className="tab"
          data-focus
          tabIndex={-1}
          disabled={refreshingContent || busy !== null}
          aria-busy={refreshingContent}
          onClick={onRefreshContent}
        >
          {refreshingContent ? 'Refreshing…' : 'Refresh content'}
        </button>
      </div>

      <h3 className="settings-group__title settings-server__heading">Server maintenance</h3>
      {isAdministrator ? (
        <>
          <p className="settings__hint">
            These actions affect every user of this Jellyfin server. The client cannot inspect the
            server&apos;s filesystem itself.
          </p>
          <div className="button-row" data-focus-row>
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              disabled={busy !== null}
              aria-busy={busy === 'scan'}
              onClick={(event) => open('scan', event.currentTarget)}
            >
              {busy === 'scan' ? 'Starting scan…' : COPY.scan.label}
            </button>
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              disabled={busy !== null}
              aria-busy={busy === 'refresh'}
              onClick={(event) => open('refresh', event.currentTarget)}
            >
              {busy === 'refresh' ? 'Starting refresh…' : COPY.refresh.label}
            </button>
          </div>

          {confirming ? (
            <div
              className="settings-confirm"
              role="group"
              aria-label={COPY[confirming].confirmTitle}
              ref={confirmRef}
            >
              <p className="settings-confirm__title">{COPY[confirming].confirmTitle}</p>
              <p className="settings__hint">{COPY[confirming].confirmBody}</p>
              <div className="button-row" data-focus-row>
                <button type="button" className="tab" data-focus tabIndex={-1} onClick={cancel}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="tab settings-danger"
                  data-focus
                  tabIndex={-1}
                  onClick={() => void run(confirming)}
                >
                  {COPY[confirming].label}
                </button>
              </div>
            </div>
          ) : null}

          {message ? <p className="settings__hint">{message}</p> : null}
          {error ? <ErrorNote>{error}</ErrorNote> : null}

          <p className="settings__hint">
            Refresh metadata is separate from a scan. For a single series, the item page&apos;s
            Refresh metadata is more targeted.
          </p>
        </>
      ) : (
        <p className="settings__hint">
          Administrator access is required for server-wide scans and metadata refreshes.
        </p>
      )}
    </div>
  )
}
