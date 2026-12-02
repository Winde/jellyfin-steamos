// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LibraryView } from '@shared/types'
import { NavRail } from './NavRail'

function mount(
  overrides: {
    updateAvailable?: boolean
    checkingUpdate?: boolean
    libraries?: LibraryView[]
  } = {}
): {
  container: HTMLElement
  onAccount: ReturnType<typeof vi.fn>
  onSettings: ReturnType<typeof vi.fn>
  onCheckForUpdates: ReturnType<typeof vi.fn>
} {
  const onAccount = vi.fn()
  const onSettings = vi.fn()
  const onCheckForUpdates = vi.fn()
  const { container } = render(
    <NavRail
      active="settings"
      libraries={overrides.libraries}
      onHome={vi.fn()}
      onBrowse={vi.fn()}
      onFavourites={vi.fn()}
      onSearch={vi.fn()}
      onSettings={onSettings}
      onAccount={onAccount}
      onSignOut={vi.fn()}
      userName="Viewer"
      serverName="Demo Server"
      version="0.9.0"
      checkingUpdate={overrides.checkingUpdate}
      onCheckForUpdates={onCheckForUpdates}
      updateAvailable={overrides.updateAvailable}
    />
  )
  return { container, onAccount, onSettings, onCheckForUpdates }
}

afterEach(() => {
  cleanup()
})

describe('NavRail footer', () => {
  it('opens the user list from the user chip and Settings from its own item', () => {
    const { onAccount, onSettings } = mount()

    fireEvent.click(screen.getByTitle('Switch user'))
    expect(onAccount).toHaveBeenCalledTimes(1)
    expect(onSettings).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTitle('Settings'))
    expect(onSettings).toHaveBeenCalledTimes(1)
  })

  it('checks for updates from the footer and marks the action when a release is waiting', () => {
    const { onCheckForUpdates } = mount({ updateAvailable: true })

    const check = screen.getByTitle('Check for updates')
    expect(check.querySelector('.rail__badge')).toBeTruthy()
    expect(screen.getByText('Update available')).toBeTruthy()
    fireEvent.click(check)
    expect(onCheckForUpdates).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Refresh content')).toBeNull()
  })

  it('shows the check as busy while it runs', () => {
    mount({ checkingUpdate: true })
    const check = screen.getByTitle('Check for updates') as HTMLButtonElement

    expect(check.disabled).toBe(true)
    expect(screen.getByText('Checking…')).toBeTruthy()
  })

  it('does not mark Settings when no update is known', () => {
    mount()
    expect(screen.queryByText('Update available')).toBeNull()
    expect(screen.getByTitle('Settings')).toBeTruthy()
  })
})

describe('NavRail dividers', () => {
  const movies: LibraryView[] = [
    { id: 'movies', name: 'Movies', collectionType: 'movies', itemTypes: ['Movie'] }
  ]

  it('divides the pages from the footer', () => {
    const { container } = mount()
    expect(container.querySelector('.rail__footer > .rail__divider')).toBeTruthy()
  })

  it('keeps the libraries label in flow as the section divider', () => {
    const { container } = mount({ libraries: movies })
    expect(container.querySelectorAll('.rail__divider')).toHaveLength(1)
    expect(container.querySelector('.rail__libraries > .rail__section-label')?.textContent).toBe(
      'Libraries'
    )
  })
})
