// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NavRail } from './NavRail'

function mount(overrides: { updateAvailable?: boolean } = {}): {
  onAccount: ReturnType<typeof vi.fn>
  onSettings: ReturnType<typeof vi.fn>
} {
  const onAccount = vi.fn()
  const onSettings = vi.fn()
  render(
    <NavRail
      active="settings"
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
      updateAvailable={overrides.updateAvailable}
    />
  )
  return { onAccount, onSettings }
}

afterEach(() => {
  cleanup()
})

describe('NavRail footer', () => {
  it('opens Account from the user chip and Settings from its own item', () => {
    const { onAccount, onSettings } = mount()

    fireEvent.click(screen.getByTitle('Account settings'))
    expect(onAccount).toHaveBeenCalledTimes(1)
    expect(onSettings).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTitle('Settings'))
    expect(onSettings).toHaveBeenCalledTimes(1)
  })

  it('marks Settings when an update is available and has no separate update action', () => {
    mount({ updateAvailable: true })

    expect(screen.getByText('Update available')).toBeTruthy()
    expect(screen.queryByTitle('Check for updates')).toBeNull()
  })

  it('leaves Settings unmarked when no update is known', () => {
    mount()
    expect(screen.queryByText('Update available')).toBeNull()
  })
})
