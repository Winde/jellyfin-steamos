import type { CredentialStorage, SessionInfo } from '@shared/types'
import { Disclosure } from '../primitives'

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
  onSwitchUser
}: {
  session: SessionInfo
  onSignOut: () => void
  onSwitchUser?: () => void
}): React.JSX.Element {
  const server = session.server
  return (
    <div>
      <div className="settings__order">
        <div className="settings-row">
          <span className="settings-row__label">Signed in as</span>
          <span className="settings-row__value">{session.user?.name ?? 'Not signed in'}</span>
        </div>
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
      </div>

      {session.storage === 'plaintext' ? (
        <p className="settings__hint">
          The system keyring is unavailable. The saved session is protected by the file permissions
          of this device only.
        </p>
      ) : null}

      <p className="settings__hint">
        Signing out removes this device&apos;s session and cached library pages. Playback, language
        and Home preferences stay on this device.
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
          language and Home preferences are stored on this device, so switching accounts keeps the
          same preferences until they are changed.
        </p>
        <p className="settings__hint">
          Stopped shows are the exception: they are stored per Jellyfin account on this device.
        </p>
      </Disclosure>
    </div>
  )
}
