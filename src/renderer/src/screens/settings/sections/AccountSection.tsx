import { useState } from 'react'
import type { CredentialStorage, SessionInfo } from '@shared/types'
import { userImageUrl, userInitial } from '../../../lib/avatars'
import { errorMessage } from '../../../lib/errors'
import { ErrorNote } from '../../../components/ui'
import { Disclosure, SettingGroup, SettingRow } from '../primitives'

const STORAGE_LABEL: Record<CredentialStorage, string> = {
  keyring: 'System keyring',
  plaintext: 'Stored in plain text',
  unavailable: 'Encryption unavailable'
}

function versionLabel(version: string | undefined): string {
  if (!version) return ''
  if (version.startsWith('v') || !/^\d/.test(version)) return version
  return `v${version}`
}

export function AccountSection({
  session,
  onSignOut,
  onSwitchUser,
  onSessionChanged
}: {
  session: SessionInfo
  onSignOut: () => void
  onSwitchUser?: () => void
  onSessionChanged?: (session: SessionInfo) => void
}): React.JSX.Element {
  const server = session.server
  const user = session.user
  const [avatarBusy, setAvatarBusy] = useState<'choose' | 'remove' | null>(null)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [avatarFailed, setAvatarFailed] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordNote, setPasswordNote] = useState<string | null>(null)

  const image =
    server && user ? userImageUrl(server.url, user.id, user.imageTag, 256) : null

  const chooseImage = async (): Promise<void> => {
    if (avatarBusy) return
    setAvatarBusy('choose')
    setAvatarError(null)
    try {
      const status = await window.jellyfin.auth.setAvatar()
      if (status) onSessionChanged?.(status)
    } catch (reason) {
      setAvatarError(errorMessage(reason, 'Could not change the profile picture.'))
    } finally {
      setAvatarBusy(null)
    }
  }

  const removeImage = async (): Promise<void> => {
    if (avatarBusy) return
    setAvatarBusy('remove')
    setAvatarError(null)
    try {
      const status = await window.jellyfin.auth.removeAvatar()
      onSessionChanged?.(status)
    } catch (reason) {
      setAvatarError(errorMessage(reason, 'Could not remove the profile picture.'))
    } finally {
      setAvatarBusy(null)
    }
  }

  const changePassword = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (passwordBusy) return
    setPasswordError(null)
    setPasswordNote(null)
    if (!newPassword) {
      setPasswordError('Enter a new password.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }
    setPasswordBusy(true)
    try {
      await window.jellyfin.auth.changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordNote(
        'Password changed. Other devices signed in as this account were signed out.'
      )
    } catch (reason) {
      setPasswordError(errorMessage(reason, 'Could not change the password.'))
    } finally {
      setPasswordBusy(false)
    }
  }

  return (
    <div>
      <SettingGroup title="Profile">
        <div className="account-profile">
          <span className="account-avatar" aria-hidden={!image}>
            {image && avatarFailed !== image ? (
              <img src={image} alt="" onError={() => setAvatarFailed(image)} />
            ) : (
              userInitial(user?.name ?? '')
            )}
          </span>
          <div className="account-profile__text">
            <p className="account-profile__name">{user?.name ?? 'Not signed in'}</p>
            <p className="account-profile__meta">
              {server ? `${server.name} ${versionLabel(server.version)}` : 'No server'}
              {user?.isAdministrator ? ' · Administrator' : ''}
            </p>
          </div>
        </div>

        <div className="settings__order">
          <div className="settings-row">
            <span className="settings-row__label">Server</span>
            <span className="settings-row__value">
              {server ? `${server.name} ${versionLabel(server.version)}` : 'No server'}
            </span>
          </div>
          <div className="settings-row">
            <span className="settings-row__label">Credentials</span>
            <span className="settings-row__value">{STORAGE_LABEL[session.storage]}</span>
          </div>
          {user ? (
            <SettingRow
              label="Profile picture"
              state={user.imageTag ? 'Set' : 'None'}
              stateOn={Boolean(user.imageTag)}
            >
              <button
                type="button"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={avatarBusy !== null}
                onClick={() => void chooseImage()}
              >
                {avatarBusy === 'choose' ? 'Choosing…' : 'Choose image'}
              </button>
              {user.imageTag ? (
                <button
                  type="button"
                  className="tab"
                  data-focus
                  tabIndex={-1}
                  disabled={avatarBusy !== null}
                  onClick={() => void removeImage()}
                >
                  {avatarBusy === 'remove' ? 'Removing…' : 'Remove image'}
                </button>
              ) : null}
            </SettingRow>
          ) : null}
        </div>

        {avatarError ? <ErrorNote>{avatarError}</ErrorNote> : null}
      </SettingGroup>

      <SettingGroup title="Security">
        {session.storage === 'plaintext' ? (
          <p className="settings__hint">
            The system keyring is unavailable. The saved session is protected by the file
            permissions of this device only.
          </p>
        ) : null}

        <Disclosure label="Change password">
          <form className="account-password" onSubmit={(event) => void changePassword(event)}>
            <label className="field">
              <span className="field__label">Current password</span>
              <input
                className="field__input"
                type="password"
                autoComplete="current-password"
                data-focus
                tabIndex={-1}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">New password</span>
              <input
                className="field__input"
                type="password"
                autoComplete="new-password"
                data-focus
                tabIndex={-1}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field__label">Confirm new password</span>
              <input
                className="field__input"
                type="password"
                autoComplete="new-password"
                data-focus
                tabIndex={-1}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </label>
            <p className="settings__hint">
              Leave the current password blank if this account has none. Other devices signed in
              as this account will be signed out.
            </p>
            {passwordError ? <ErrorNote>{passwordError}</ErrorNote> : null}
            {passwordNote ? (
              <p className="note note--ok" role="status">
                {passwordNote}
              </p>
            ) : null}
            <div className="button-row" data-focus-row>
              <button
                type="submit"
                className="tab"
                data-focus
                tabIndex={-1}
                disabled={passwordBusy}
              >
                {passwordBusy ? 'Saving…' : 'Save password'}
              </button>
            </div>
          </form>
        </Disclosure>
      </SettingGroup>

      <SettingGroup title="Session">
        <p className="settings__hint">
          Signing out removes this device&apos;s session and cached library pages. Playback,
          language and Home preferences stay on this device.
        </p>
        <div className="button-row" data-focus-row>
          {onSwitchUser ? (
            <button
              type="button"
              className="tab"
              data-focus
              tabIndex={-1}
              onClick={onSwitchUser}
            >
              Switch user
            </button>
          ) : null}
          <button
            type="button"
            className="tab settings-danger"
            data-focus
            tabIndex={-1}
            onClick={onSignOut}
          >
            Sign out
          </button>
        </div>

        <Disclosure label="What follows this account">
          <p className="settings__hint">
            Jellyfin accounts keep their own watch history, favourites and progress. Playback,
            language and Home preferences are stored on this device, so switching accounts keeps
            the same preferences until they are changed.
          </p>
          <p className="settings__hint">
            Stopped shows are the exception: they are stored per Jellyfin account on this device.
          </p>
        </Disclosure>
      </SettingGroup>
    </div>
  )
}
