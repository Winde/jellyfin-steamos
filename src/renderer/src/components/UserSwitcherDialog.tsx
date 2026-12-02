import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PublicUser, SessionInfo } from '@shared/types'
import { focusWithin } from '../nav/focus'
import { userImageUrl, userInitial } from '../lib/avatars'
import { errorMessage } from '../lib/errors'
import { DelayedSpinner, Empty, ErrorNote } from './ui'

type Step =
  | { name: 'list' }
  | { name: 'user'; user: PublicUser }
  | { name: 'manual' }

function lastSeen(value?: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString()
}

/**
 * Lists the accounts the server offers on its login screen. Opening it never
 * touches the signed-in session; a different account replaces it only after the
 * server accepts that account's credentials.
 *
 * The manual form covers accounts the server keeps off its public list, such as
 * hidden users, and uses the same sign-in path as onboarding.
 */
export function UserSwitcherDialog({
  session,
  onClose,
  onSwitched
}: {
  session: SessionInfo
  onClose: () => void
  onSwitched: (status: SessionInfo) => void
}): React.JSX.Element {
  const [users, setUsers] = useState<PublicUser[] | null>(null)
  const [brokenImages, setBrokenImages] = useState<Set<string>>(() => new Set())
  const [loadError, setLoadError] = useState<string | null>(null)
  const [step, setStep] = useState<Step>({ name: 'list' })
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const usernameField = useRef<HTMLInputElement>(null)
  const passwordField = useRef<HTMLInputElement>(null)
  const alive = useRef(true)

  const load = useCallback((): void => {
    setUsers(null)
    setLoadError(null)
    window.jellyfin.auth
      .users()
      .then((list) => {
        if (alive.current) setUsers(list)
      })
      .catch((reason: unknown) => {
        if (alive.current) setLoadError(errorMessage(reason, 'Could not load accounts.'))
      })
  }, [])

  useEffect(() => {
    alive.current = true
    load()
    return () => {
      alive.current = false
    }
  }, [load])

  useLayoutEffect(() => {
    if (step.name === 'user') passwordField.current?.focus()
    else if (step.name === 'manual') usernameField.current?.focus()
    else if (dialog.current) focusWithin(dialog.current)
  }, [step.name])

  const choose = (user: PublicUser): void => {
    if (busy) return
    if (user.id === session.user?.id) {
      onClose()
      return
    }
    setPassword('')
    setError(null)
    setStep({ name: 'user', user })
  }

  const openManual = (): void => {
    if (busy) return
    setUsername('')
    setPassword('')
    setError(null)
    setStep({ name: 'manual' })
  }

  const back = (): void => {
    if (busy) return
    setPassword('')
    setError(null)
    setStep({ name: 'list' })
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy || step.name === 'list') return
    const serverUrl = session.server?.url
    setBusy(true)
    setError(null)
    try {
      let status: SessionInfo
      if (step.name === 'user') {
        status = await window.jellyfin.auth.switchUser(step.user.id, password)
      } else {
        const name = username.trim()
        if (!serverUrl || !name) {
          setBusy(false)
          return
        }
        status = await window.jellyfin.auth.signIn(serverUrl, name, password)
      }
      onSwitched(status)
    } catch (reason) {
      setError(errorMessage(reason, 'Could not sign in to that account.'))
      setBusy(false)
    }
  }

  const current = session.user
  const listed = users ?? []
  const listedCurrent = current ? listed.find((user) => user.id === current.id) : undefined
  // The signed-in user can be absent from the public list (hidden, remote
  // access off, or device-restricted), so keep the session's own image tag.
  const currentEntry: PublicUser | null = current
    ? {
        id: current.id,
        name: current.name,
        imageTag: listedCurrent?.imageTag ?? current.imageTag ?? null,
        hasPassword: listedCurrent?.hasPassword,
        lastLogin: listedCurrent?.lastLogin ?? null
      }
    : null
  const others = listed
    .filter((user) => user.id !== current?.id)
    .sort((a, b) => a.name.localeCompare(b.name))
  const rows = currentEntry ? [currentEntry, ...others] : others
  const serverUrl = session.server?.url ?? ''

  if (step.name === 'user' || step.name === 'manual') {
    const manual = step.name === 'manual'
    const heading = manual ? 'Sign in with a username' : `Sign in as ${step.user.name}`
    return (
      <div className="dialog-backdrop" onClick={() => !busy && onClose()}>
        <div
          className="dialog dialog--users"
          data-step="form"
          role="dialog"
          aria-modal="true"
          aria-label={heading}
          ref={dialog}
          onClick={(event) => event.stopPropagation()}
        >
          <h2 className="dialog__title">{heading}</h2>
          <p className="dialog__message">
            {current
              ? `${current.name} stays signed in until this account is accepted.`
              : 'Sign in with this account to continue.'}
          </p>
          <form className="user-switch__form" onSubmit={(event) => void submit(event)}>
            {manual ? (
              <label className="field">
                <span className="field__label">Username</span>
                <input
                  ref={usernameField}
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
            ) : null}
            <label className="field">
              <span className="field__label">Password</span>
              <input
                ref={passwordField}
                className="field__input"
                type="password"
                autoComplete="current-password"
                data-focus
                tabIndex={-1}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <p className="user-switch__hint">Leave this blank if the account has no password.</p>
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <div className="dialog__actions" data-focus-row>
              <button
                type="button"
                className="button button--ghost user-switch__back"
                data-focus
                tabIndex={-1}
                disabled={busy}
                onClick={back}
              >
                Back
              </button>
              <button
                type="submit"
                className="button button--primary"
                data-focus
                tabIndex={-1}
                disabled={busy || (manual && !username.trim()) || !serverUrl}
              >
                {busy ? 'Signing in…' : manual ? 'Sign in' : 'Switch'}
              </button>
            </div>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog dialog--users"
        data-step="list"
        role="dialog"
        aria-modal="true"
        aria-label="Switch user"
        ref={dialog}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="dialog__title">Switch user</h2>
        <p className="dialog__message">
          {session.server ? `Accounts on ${session.server.name}.` : 'Accounts on this server.'}{' '}
          The current account stays signed in until you choose another.
        </p>

        {loadError ? (
          <>
            <ErrorNote>{loadError}</ErrorNote>
            <div className="dialog__actions">
              <button
                type="button"
                className="button button--ghost"
                data-focus
                tabIndex={-1}
                onClick={onClose}
              >
                Close
              </button>
              <button
                type="button"
                className="button button--primary"
                data-focus
                tabIndex={-1}
                onClick={load}
              >
                Try again
              </button>
            </div>
          </>
        ) : users === null ? (
          <DelayedSpinner label="Loading accounts" />
        ) : rows.length ? (
          <ul className="user-switch__list">
            {rows.map((user) => {
              const isCurrent = user.id === current?.id
              const image = serverUrl
                ? userImageUrl(serverUrl, user.id, user.imageTag, 180)
                : null
              const seen = lastSeen(user.lastLogin)
              return (
                <li key={user.id}>
                  <button
                    type="button"
                    className="user-switch__item"
                    data-focus
                    tabIndex={-1}
                    aria-current={isCurrent ? 'true' : undefined}
                    onClick={() => choose(user)}
                  >
                    {image && !brokenImages.has(image) ? (
                      <img
                        className="user-switch__avatar"
                        src={image}
                        alt=""
                        onError={() => {
                          setBrokenImages((current) => new Set(current).add(image))
                        }}
                      />
                    ) : (
                      <span className="user-switch__avatar" aria-hidden>
                        {userInitial(user.name)}
                      </span>
                    )}
                    <span className="user-switch__text">
                      <span className="user-switch__name">{user.name}</span>
                      <span className="user-switch__meta">
                        {isCurrent ? 'Signed in' : seen ? `Last signed in ${seen}` : 'Sign in'}
                      </span>
                    </span>
                    {isCurrent ? <span className="user-switch__badge">Current</span> : null}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <Empty>No accounts are available to sign in here.</Empty>
        )}

        <div className="dialog__actions">
          {serverUrl ? (
            <button
              type="button"
              className="button button--ghost user-switch__manual"
              data-focus
              tabIndex={-1}
              onClick={openManual}
            >
              Sign in with a username
            </button>
          ) : null}
          <button
            type="button"
            className="button button--ghost"
            data-focus
            tabIndex={-1}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
