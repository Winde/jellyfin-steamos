import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CredentialStorage, DiscoveredServer } from '@shared/types'
import { focusFirst } from '../nav/focus'
import { errorMessage } from '../lib/errors'
import { ErrorNote, Spinner } from '../components/ui'

type Step = 'server' | 'quick' | 'password'

export function Onboarding({ onSignedIn }: { onSignedIn: () => void }): React.JSX.Element {
  const [step, setStep] = useState<Step>('server')
  const [servers, setServers] = useState<DiscoveredServer[]>([])
  const [discovering, setDiscovering] = useState(true)
  const [address, setAddress] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [quick, setQuick] = useState<{ code: string; secret: string } | null>(null)
  const [storage, setStorage] = useState<CredentialStorage | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    window.jellyfin.auth
      .discover()
      .then((found) => {
        if (!cancelled) setServers(found)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setDiscovering(false)
      })
    window.jellyfin.auth
      .storage()
      .then(setStorage)
      .catch(() => setStorage('unavailable'))
    return () => {
      cancelled = true
    }
  }, [])

  useLayoutEffect(() => {
    if (step === 'server') focusFirst('.server-card, .field__input', root.current ?? undefined)
    else if (step === 'quick') focusFirst('.quick__cancel', root.current ?? undefined)
    else focusFirst('.field__input', root.current ?? undefined)
  }, [step])

  useEffect(() => {
    if (step !== 'quick' || !quick) return
    let cancelled = false
    const timer = window.setInterval(() => {
      void window.jellyfin.auth
        .quickConnectPoll(quick.secret)
        .then((status) => {
          if (!cancelled && status?.signedIn) onSignedIn()
        })
        .catch((reason) => {
          if (!cancelled) {
            setError(errorMessage(reason, 'Quick Connect failed.'))
            setStep('password')
          }
        })
    }, 2000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [step, quick, onSignedIn])

  useEffect(() => {
    return () => {
      void window.jellyfin.auth.quickConnectCancel().catch(() => {})
    }
  }, [])

  const startQuick = async (url: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const server = await window.jellyfin.auth.addServer(url)
      setAddress(server.url)
      const result = await window.jellyfin.auth.quickConnectStart(server.url)
      setQuick(result)
      setStep('quick')
    } catch (reason) {
      setError(errorMessage(reason, 'Could not start Quick Connect. Use your password instead.'))
      setStep('password')
    } finally {
      setBusy(false)
    }
  }

  const submitPassword = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const status = await window.jellyfin.auth.signIn(address, username, password)
      if (status.signedIn) onSignedIn()
    } catch (reason) {
      setError(errorMessage(reason, 'Sign-in failed.'))
    } finally {
      setBusy(false)
    }
  }

  const back = useCallback((): void => {
    void window.jellyfin.auth.quickConnectCancel().catch(() => {})
    setQuick(null)
    setError(null)
    setStep('server')
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' && event.key !== 'Esc') return
      event.preventDefault()
      event.stopPropagation()
      back()
    }
    const onBack = (): void => back()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('jellyfin:onboarding-back', onBack)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('jellyfin:onboarding-back', onBack)
    }
  }, [back])

  const storageNote =
    storage === 'unavailable'
      ? 'Nothing is kept between launches; your password is never stored.'
      : storage === 'plaintext'
        ? 'Your sign-in is saved with weaker encryption on this system. The password itself is never stored.'
        : 'Only the sign-in token is kept, encrypted by the OS.'

  return (
    <div className="onboarding" ref={root}>
      <div className="onboarding__panel">
        <p className="onboarding__brand">Jellyfin TV</p>
        <p className="onboarding__unofficial">Unofficial client · not affiliated with the Jellyfin project</p>

        {step === 'server' ? (
          <>
            <h1 className="onboarding__title">Choose a server</h1>
            <p className="onboarding__lede">
              Pick a Jellyfin server on your network, or enter its address.
            </p>
            <div className="server-list">
              {servers.map((server) => (
                <button
                  key={server.url}
                  type="button"
                  className="server-card"
                  data-focus
                  tabIndex={-1}
                  onClick={() => void startQuick(server.url)}
                >
                  <span className="server-card__name">{server.name}</span>
                  <span className="server-card__url">{server.url}</span>
                </button>
              ))}
              {discovering ? (
                <p className="onboarding__muted">
                  <Spinner label="Looking for servers" />
                </p>
              ) : null}
              {!discovering && !servers.length ? (
                <p className="onboarding__muted">No server answered. Enter the address below.</p>
              ) : null}
            </div>
            <form
              className="onboarding__form"
              onSubmit={(event) => {
                event.preventDefault()
                if (address.trim()) void startQuick(address)
              }}
            >
              <label className="field">
                <span className="field__label">Server address</span>
                <input
                  className="field__input"
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  spellCheck={false}
                  data-focus
                  tabIndex={-1}
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="jellyfin.example.com:8096"
                />
              </label>
              <button
                type="submit"
                className="button button--primary"
                data-focus
                tabIndex={-1}
                disabled={busy || !address.trim()}
              >
                {busy ? 'Connecting…' : 'Connect'}
              </button>
            </form>
            <p className="onboarding__hint">
              A TV can use Quick Connect: the server shows a code, and you approve it from your phone.
            </p>
          </>
        ) : null}

        {step === 'quick' && quick ? (
          <>
            <h1 className="onboarding__title">Quick Connect</h1>
            <p className="onboarding__lede">
              Open the Jellyfin web UI or mobile app for {address}, go to Quick Connect, and enter
              this code.
            </p>
            <p className="quick__code" aria-label={`Quick Connect code ${quick.code}`}>
              {quick.code}
            </p>
            <p className="onboarding__muted">
              <Spinner label="Waiting for approval" />
            </p>
            <div className="button-row" data-focus-row>
              <button
                type="button"
                className="button button--ghost quick__cancel"
                data-focus
                tabIndex={-1}
                onClick={back}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button button--primary"
                data-focus
                tabIndex={-1}
                onClick={() => setStep('password')}
              >
                Use password
              </button>
            </div>
          </>
        ) : null}

        {step === 'password' ? (
          <>
            <h1 className="onboarding__title">Sign in</h1>
            <p className="onboarding__lede">{address || 'Your Jellyfin account'}</p>
            <form className="onboarding__form" onSubmit={submitPassword}>
              <label className="field">
                <span className="field__label">Username</span>
                <input
                  className="field__input"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  data-focus
                  tabIndex={-1}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field__label">Password</span>
                <input
                  className="field__input"
                  type="password"
                  autoComplete="current-password"
                  data-focus
                  tabIndex={-1}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              {error ? <ErrorNote>{error}</ErrorNote> : null}
              <button
                type="submit"
                className="button button--primary"
                data-focus
                tabIndex={-1}
                disabled={busy || !username.trim() || !password}
              >
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
            <div className="button-row" data-focus-row>
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={back}
              >
                Back
              </button>
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={() => void startQuick(address)}
              >
                Try Quick Connect
              </button>
            </div>
            <p className="onboarding__hint">{storageNote}</p>
          </>
        ) : null}

        {step !== 'password' && error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
    </div>
  )
}
