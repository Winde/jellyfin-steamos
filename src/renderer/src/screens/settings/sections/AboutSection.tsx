import { useAsync } from '../../../lib/useAsync'
import { Disclosure } from '../primitives'

function versionLabel(version: string | null): string {
  if (!version) return 'Unknown'
  return version.startsWith('v') ? version : `v${version}`
}

function platformLabel(platform: string | null | undefined): string {
  if (!platform) return 'Unknown'
  if (platform === 'win32') return 'Windows'
  if (platform === 'linux') return 'Linux'
  if (platform === 'darwin') return 'macOS'
  return platform
}

export function AboutSection({
  version,
  onLicences
}: {
  version: string | null
  onLicences: () => void
}): React.JSX.Element {
  const platform = useAsync(() => window.jellyfin.app.platform(), [])

  return (
    <div>
      <div className="settings__order">
        <div className="settings-row">
          <span className="settings-row__label">Jellyfin TV</span>
          <span className="settings-row__value">{versionLabel(version)}</span>
        </div>
        <div className="settings-row">
          <span className="settings-row__label">Platform</span>
          <span className="settings-row__value">
            {platform.loading ? 'Checking…' : platformLabel(platform.data)}
          </span>
        </div>
      </div>

      <p className="settings__hint">
        Updates are checked from <strong>Check for updates</strong> in the left rail. Nothing
        installs automatically.
      </p>

      <div className="settings__order">
        <div className="settings-row">
          <span className="settings-row__label">Licences and notices</span>
          <div className="settings-row__actions" data-focus-row>
            <button type="button" className="tab" data-focus tabIndex={-1} onClick={onLicences}>
              Open
            </button>
          </div>
        </div>
      </div>
      <p className="settings__hint">
        Jellyfin TV is an unofficial, MIT-licensed client. The bundled mpv engine is
        GPLv2-or-later with an LGPL FFmpeg; its notices, sources and every licence text are listed
        here.
      </p>
      <p className="settings__hint">
        The optional calendar series and film dates use TVmaze (data under CC BY-SA) and TMDb. This
        product uses the TMDb API but is not endorsed or certified by TMDb.
      </p>

      <Disclosure label="Build details">
        <p className="settings__hint">
          Version {versionLabel(version)}
          {platform.data ? ` · ${platformLabel(platform.data)}` : ''}
        </p>
        <p className="settings__hint">
          Updates come from GitHub Releases. A writable AppImage can replace itself; other builds
          only point at the download.
        </p>
      </Disclosure>
    </div>
  )
}
