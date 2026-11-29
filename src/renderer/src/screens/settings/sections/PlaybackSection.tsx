import type { DisplayInfo, Settings } from '@shared/types'
import { BITRATE_OPTIONS } from '@shared/settings'
import { detectHdr } from '../../../lib/hdr'
import { useAsync } from '../../../lib/useAsync'
import { ChoiceRow, Disclosure, SettingGroup, SettingRow } from '../primitives'

export function PlaybackSection({
  settings,
  update
}: {
  settings: Settings
  update: (next: Partial<Settings>) => void
}): React.JSX.Element {
  const native = useAsync(() => window.jellyfin.native.status(), [])
  const display = useAsync(() => window.jellyfin.app.displayInfo(), [])
  const localHdr = detectHdr()
  const hdr: DisplayInfo = display.data ?? {
    hdr: localHdr.supported,
    colorDepth: localHdr.colorDepth,
    depthPerComponent: 0,
    colorSpace: '',
    summary: localHdr.summary
  }
  const hdrSupported = hdr.hdr || localHdr.supported
  const hdrState =
    settings.hdrMode === 'off'
      ? 'Off'
      : settings.hdrMode === 'force'
        ? 'Forced'
        : hdrSupported
          ? 'Detected'
          : 'Not detected'

  return (
    <>
      <SettingGroup title="Video quality">
        <ChoiceRow
          label="Maximum streaming bitrate"
          value={settings.maxBitrate}
          options={BITRATE_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label
          }))}
          onChange={(maxBitrate) => void update({ maxBitrate })}
          hint="Auto in the player uses this cap. A player choice overrides it for that playback."
        />
        <Disclosure label="When the server still transcodes">
          <p className="settings__hint">
            No limit removes the bitrate cap. The server can still transcode for codecs, HDR or
            subtitles. In the player, Auto uses this limit; a chosen value applies to that playback
            only.
          </p>
        </Disclosure>
      </SettingGroup>

      <SettingGroup title="Playback engine">
        <ChoiceRow
          label="Engine"
          value={settings.playerEngine}
          options={[
            { value: 'web', label: 'Web (default)' },
            { value: 'mpv', label: 'Native (mpv)', disabled: !native.data?.available }
          ]}
          onChange={(playerEngine) => void update({ playerEngine })}
          hint="Web is the default. Native is experimental and is the only path that can show HDR in SteamOS Game Mode."
        />
        {native.data?.available ? (
          <p className="settings__hint">
            mpv {native.data.version ?? 'unknown version'} ·{' '}
            {native.data.prewarmed ? 'prewarmed' : 'not prewarmed'}
          </p>
        ) : native.data ? (
          <p className="settings__hint">
            {native.data.reason ?? 'mpv is not available.'} This build may omit the bundled engine;
            install io.mpv.Mpv with Flatpak or set JELLYFIN_MPV_PATH.
          </p>
        ) : native.error ? (
          <p className="settings__hint">Could not check the native player: {native.error}</p>
        ) : (
          <p className="settings__hint">Checking the native player…</p>
        )}
        {native.data ? (
          <Disclosure label="Engine details">
            <p className="settings__hint">
              {native.data.available
                ? `mpv ${native.data.version ?? 'unknown version'} at ${
                    native.data.path ?? 'an unknown path'
                  } · ${native.data.prewarmed ? 'prewarmed' : 'not prewarmed'}`
                : (native.data.reason ?? 'mpv is not available.')}
            </p>
            <p className="settings__hint">Takes effect on the next playback.</p>
          </Disclosure>
        ) : null}
      </SettingGroup>

      <SettingGroup title="HDR">
        <SettingRow
          label="This display"
          state={hdrState}
          stateOn={
            settings.hdrMode !== 'off' && (settings.hdrMode === 'force' || hdrSupported)
          }
        >
          <span className="settings__hint settings-row__value">{hdr.summary}</span>
        </SettingRow>
        <ChoiceRow
          label="HDR mode"
          value={settings.hdrMode}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'force', label: 'Force HDR' },
            { value: 'off', label: 'Off' }
          ]}
          onChange={(hdrMode) => void update({ hdrMode })}
          hint={
            settings.hdrMode === 'force'
              ? 'HDR sources are advertised even though this display reports SDR. Confirm with the TV’s HDR indicator.'
              : hdrSupported
                ? 'This display reports high dynamic range. HDR10 and HLG sources can direct play when the codecs support them.'
                : 'This display reports standard dynamic range. HDR sources are converted to SDR unless you force HDR.'
          }
        />
        <Disclosure label="Detection details">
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
              Both Wayland and X11 are present. Electron may be running through XWayland, which does
              not carry the compositor&apos;s HDR state.
            </p>
          ) : null}
          <p className="settings__hint">
            Force HDR is for a display that reports SDR incorrectly, such as SteamOS Game Mode when
            the TV shows HDR. The TV&apos;s indicator is the real confirmation.
          </p>
          <p className="settings__hint">Takes effect on the next playback.</p>
        </Disclosure>
      </SettingGroup>

      <SettingGroup title="Up next">
        <ChoiceRow
          label="Next episode"
          value={settings.autoplayNext ? 'autoplay' : 'ask'}
          options={[
            { value: 'autoplay', label: 'Autoplay' },
            { value: 'ask', label: 'Ask first' }
          ]}
          onChange={(value) => void update({ autoplayNext: value === 'autoplay' })}
          hint="The Up Next card appears in the last 15 seconds. With Autoplay, the next episode starts when this one ends unless you press Back."
        />
      </SettingGroup>
    </>
  )
}
