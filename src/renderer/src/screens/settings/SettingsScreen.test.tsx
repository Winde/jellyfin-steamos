// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JellyfinApi, LibraryView, SessionInfo, Settings } from '@shared/types'
import { DEFAULT_HOME_ORDER, defaultWatchingSort } from '@shared/settings'
import { defaultCalendarSettings } from '@shared/calendar'
import { setFocused } from '../../nav/focus'
import { SettingsScreen, type SettingsScreenProps } from './SettingsScreen'

const libraries: LibraryView[] = [
  { id: 'movies', name: 'Movies', collectionType: 'movies', itemTypes: [] },
  { id: 'shows', name: 'Shows', collectionType: 'tvshows', itemTypes: [] }
]

function baseSettings(): Settings {
  return {
    maxBitrate: 120_000_000,
    autoplayNext: true,
    preferredAudioLanguages: [],
    preferredSubtitleLanguages: [],
    homeOrder: [...DEFAULT_HOME_ORDER],
    hiddenHomeRows: [],
    hideWatchedRows: [],
    homeRowShapes: {},
    watchingSort: defaultWatchingSort(),
    railLibraries: null,
    hdrMode: 'auto',
    playerEngine: 'web',
    calendar: defaultCalendarSettings()
  }
}

function session(administrator: boolean): SessionInfo {
  return {
    signedIn: true,
    server: { url: 'http://tv', name: 'Jellyfin', version: '10.10.7', id: 's1' },
    user: {
      id: 'u1',
      name: 'carlo',
      serverName: 'Jellyfin',
      isAdministrator: administrator
    },
    storage: 'keyring'
  }
}

let settings: Settings
let setSettings: ReturnType<typeof vi.fn>
let backupExport: ReturnType<typeof vi.fn>
let backupOpen: ReturnType<typeof vi.fn>
let backupApply: ReturnType<typeof vi.fn>
let scan: ReturnType<typeof vi.fn>
let refreshMetadata: ReturnType<typeof vi.fn>
let resume: ReturnType<typeof vi.fn>
let stopped: Awaited<ReturnType<JellyfinApi['watching']['stopped']>>

function mount(overrides: Partial<SettingsScreenProps> = {}): {
  onSignOut: ReturnType<typeof vi.fn>
  onRefreshContent: ReturnType<typeof vi.fn>
  onLicences: ReturnType<typeof vi.fn>
  onSettingsChanged: ReturnType<typeof vi.fn>
} {
  const onSignOut = vi.fn()
  const onRefreshContent = vi.fn()
  const onLicences = vi.fn()
  const onSettingsChanged = vi.fn()

  window.jellyfin = {
    settings: {
      get: async () => settings,
      set: setSettings
    },
    backup: {
      export: backupExport,
      open: backupOpen,
      apply: backupApply
    },
    catalog: {
      browse: async () => ({ libraries })
    },
    native: {
      status: async () => ({
        available: true,
        engine: settings.playerEngine,
        platform: 'linux',
        path: '/usr/bin/mpv',
        version: '0.42',
        prewarmed: false,
        playing: false,
        reason: null
      })
    },
    app: {
      displayInfo: async () => ({
        hdr: false,
        colorDepth: 24,
        depthPerComponent: 8,
        colorSpace: 'srgb',
        summary: 'SDR · 24-bit · sRGB'
      }),
      platform: async () => 'linux'
    },
    watching: {
      stopped: async () => stopped,
      resume
    },
    library: {
      scan,
      refreshMetadata
    }
  } as unknown as JellyfinApi

  render(
    <SettingsScreen
      session={session(true)}
      version="0.9.0"
      knownUpdate={null}
      onLicences={onLicences}
      onSignOut={onSignOut}
      onRefreshContent={onRefreshContent}
      onSettingsChanged={onSettingsChanged}
      {...overrides}
    />
  )

  return { onSignOut, onRefreshContent, onLicences, onSettingsChanged }
}

beforeEach(() => {
  document.body.innerHTML = ''
  setFocused(null)
  settings = baseSettings()
  stopped = []
  setSettings = vi.fn(async (next: Partial<Settings>) => {
    settings = { ...settings, ...next }
    return settings
  })
  backupExport = vi.fn(async () => ({ canceled: true, path: null, sections: [] }))
  backupOpen = vi.fn(async () => ({ canceled: true, preview: null }))
  backupApply = vi.fn(async () => ({ applied: [], skipped: [] }))
  scan = vi.fn(async () => ({ started: true, message: 'Library scan started.' }))
  refreshMetadata = vi.fn(async () => ({ started: true, message: 'Metadata refresh started.' }))
  resume = vi.fn(async () => true)
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 100, bottom: 50, width: 100, height: 50, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  globalThis.requestAnimationFrame = vi.fn(() => 0) as unknown as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = vi.fn() as unknown as typeof cancelAnimationFrame
})

afterEach(() => {
  cleanup()
})

describe('Settings master–detail', () => {
  it('opens on Playback with the master focused and all sections for an administrator', async () => {
    mount()

    const playback = await screen.findByRole('button', { name: /^Playback/ })
    expect(document.activeElement).toBe(playback)
    expect(screen.getByRole('heading', { name: 'Playback' })).toBeTruthy()
    for (const label of ['Languages', 'Home & menus', 'Account', 'Backup', 'Server', 'About']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${label}`) })).toBeTruthy()
    }
    expect(await screen.findByRole('button', { name: '80 Mbps' })).toBeTruthy()
  })

  it('selects a section on focus and enters it with A', async () => {
    mount()
    const languages = await screen.findByRole('button', { name: /^Languages/ })

    fireEvent.focus(languages)
    expect(await screen.findByRole('heading', { name: 'Languages' })).toBeTruthy()

    fireEvent.click(languages)
    await waitFor(() => expect(document.activeElement?.textContent).toBe('English'))
  })

  it('saves a bitrate change and updates the master summary', async () => {
    const { onSettingsChanged } = mount()
    const bitrate = await screen.findByRole('button', { name: '80 Mbps' })

    fireEvent.click(bitrate)

    await waitFor(() => expect(setSettings).toHaveBeenCalledWith({ maxBitrate: 80_000_000 }))
    expect(await screen.findByText('80 Mbps · Web · HDR auto')).toBeTruthy()
    expect(onSettingsChanged).toHaveBeenCalled()
    expect(await screen.findByText('Saved')).toBeTruthy()
  })

  it('rolls a failed save back and shows the error in the detail', async () => {
    const { onSettingsChanged } = mount()
    setSettings.mockRejectedValueOnce(new Error('disk full'))
    const bitrate = await screen.findByRole('button', { name: '80 Mbps' })

    fireEvent.click(bitrate)

    expect(await screen.findByText('disk full')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('120 Mbps · Web · HDR auto')).toBeTruthy())
    expect(onSettingsChanged).not.toHaveBeenCalled()
  })

  it('keeps Refresh content available to a non-administrator without server maintenance', async () => {
    mount({ session: session(false), initialSection: 'server' })
    expect(await screen.findByRole('button', { name: 'Refresh content' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Scan libraries' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Refresh metadata' })).toBeNull()
    expect(
      screen.getByText('Administrator access is required for server-wide scans and metadata refreshes.')
    ).toBeTruthy()
  })

  it('confirms a server-wide scan before starting it', async () => {
    mount()
    fireEvent.focus(await screen.findByRole('button', { name: /^Server/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Scan libraries' }))

    const confirm = await screen.findByRole('group', { name: 'Scan every library?' })
    expect(scan).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Scan libraries' }))

    await waitFor(() => expect(scan).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Library scan started.')).toBeTruthy()
  })

  it('toggles a library in the rail from the Home tabs', async () => {
    mount()
    fireEvent.focus(await screen.findByRole('button', { name: /^Home & menus/ }))
    fireEvent.click(await screen.findByRole('tab', { name: 'Rail' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Shows' }))

    await waitFor(() => expect(setSettings).toHaveBeenCalledWith({ railLibraries: ['movies'] }))
  })

  it('opens the account section and asks the app to sign out', async () => {
    const { onSignOut } = mount({ initialSection: 'account' })
    const account = await screen.findByRole('button', { name: /^Account/ })
    expect(document.activeElement).toBe(account)
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('exports selected backup sections and restores a chosen file', async () => {
    backupOpen.mockResolvedValueOnce({
      canceled: false,
      preview: {
        path: 'C:\\backup.json',
        version: 1,
        exportedAt: '2026-12-02T18:30:00.000Z',
        appVersion: '1.2.0',
        account: null,
        sameAccount: true,
        sections: [
          { id: 'settings', count: 1 },
          { id: 'calendarInterests', count: 2 }
        ]
      }
    })
    backupApply.mockResolvedValueOnce({
      applied: ['settings', 'calendarInterests'],
      skipped: []
    })

    mount({ initialSection: 'data' })
    fireEvent.click(await screen.findByRole('button', { name: 'Export…' }))
    await waitFor(() =>
      expect(backupExport).toHaveBeenCalledWith([
        'settings',
        'calendarInterests',
        'calendarHidden',
        'stopped'
      ])
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Choose backup…' }))
    expect(await screen.findByText(/Version 1 · Jellyfin TV 1\.2\.0/)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Import selected' }))
    await waitFor(() =>
      expect(backupApply).toHaveBeenCalledWith(['settings', 'calendarInterests'])
    )
    expect(await screen.findByText(/Imported settings, calendar interests/)).toBeTruthy()
  })

  it('refreshes cached content from Server', async () => {
    const { onRefreshContent } = mount({ initialSection: 'server' })
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh content' }))
    expect(onRefreshContent).toHaveBeenCalledTimes(1)
  })

  it('shows the refresh in progress', async () => {
    mount({ initialSection: 'server', refreshingContent: true })
    const refresh = (await screen.findByRole('button', { name: 'Refreshing…' })) as HTMLButtonElement
    expect(refresh.disabled).toBe(true)
  })
})
