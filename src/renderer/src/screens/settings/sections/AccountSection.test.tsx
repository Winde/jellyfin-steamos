// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JellyfinApi, SessionInfo } from '@shared/types'
import { AccountSection } from './AccountSection'

const baseSession: SessionInfo = {
  signedIn: true,
  server: {
    url: 'http://media.local:8096',
    name: 'Living Room',
    version: '10.10.7',
    id: 'server-1'
  },
  user: {
    id: 'u1',
    name: 'Carlo',
    serverName: 'Living Room',
    isAdministrator: true
  },
  storage: 'keyring'
}

let setAvatar: ReturnType<typeof vi.fn>
let removeAvatar: ReturnType<typeof vi.fn>
let changePassword: ReturnType<typeof vi.fn>

function mount(
  session: SessionInfo = baseSession,
  onSessionChanged = vi.fn()
): {
  onSessionChanged: ReturnType<typeof vi.fn>
  onSignOut: ReturnType<typeof vi.fn>
  onSwitchUser: ReturnType<typeof vi.fn>
} {
  const onSignOut = vi.fn()
  const onSwitchUser = vi.fn()
  render(
    <AccountSection
      session={session}
      onSignOut={onSignOut}
      onSwitchUser={onSwitchUser}
      onSessionChanged={onSessionChanged}
    />
  )
  return { onSessionChanged, onSignOut, onSwitchUser }
}

beforeEach(() => {
  setAvatar = vi.fn(async () => ({
    ...baseSession,
    user: { ...baseSession.user!, imageTag: 'tag-new' }
  }))
  removeAvatar = vi.fn(async () => baseSession)
  changePassword = vi.fn(async () => undefined)
  window.jellyfin = {
    auth: { setAvatar, removeAvatar, changePassword }
  } as unknown as JellyfinApi
})

afterEach(() => {
  cleanup()
})

describe('AccountSection', () => {
  it('shows the account, its role and the fallback initial', () => {
    mount()

    expect(screen.getByText('Carlo')).toBeTruthy()
    expect(screen.getByText(/Living Room v10\.10\.7 · Administrator/)).toBeTruthy()
    expect(screen.getByText('None')).toBeTruthy()
    expect(screen.getByText('C')).toBeTruthy()
    expect(screen.queryByText('Remove image')).toBeNull()
  })

  it('renders the server picture when the account has one', () => {
    mount({
      ...baseSession,
      user: { ...baseSession.user!, imageTag: 'abc' }
    })

    const image = document.querySelector<HTMLImageElement>('.account-avatar img')
    expect(image?.getAttribute('src')).toContain('/UserImage?userId=u1&tag=abc')
    expect(screen.getByText('Set')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove image' })).toBeTruthy()
  })

  it('uploads a chosen picture and passes the refreshed session back', async () => {
    const { onSessionChanged } = mount()

    fireEvent.click(screen.getByRole('button', { name: 'Choose image' }))

    await waitFor(() => expect(setAvatar).toHaveBeenCalledTimes(1))
    expect(onSessionChanged).toHaveBeenCalledWith(
      expect.objectContaining({ user: expect.objectContaining({ imageTag: 'tag-new' }) })
    )
  })

  it('removes the picture without touching the session otherwise', async () => {
    const { onSessionChanged } = mount({
      ...baseSession,
      user: { ...baseSession.user!, imageTag: 'abc' }
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove image' }))

    await waitFor(() => expect(removeAvatar).toHaveBeenCalledTimes(1))
    expect(onSessionChanged).toHaveBeenCalledWith(baseSession)
  })

  it('reports an upload failure in place', async () => {
    setAvatar.mockRejectedValueOnce(new Error('That file is not an image.'))
    mount()

    fireEvent.click(screen.getByRole('button', { name: 'Choose image' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'That file is not an image.'
    )
  })

  it('changes the password and says other devices were signed out', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old' } })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'new' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    await waitFor(() => expect(changePassword).toHaveBeenCalledWith('old', 'new'))
    expect((await screen.findByRole('status')).textContent).toContain(
      'Other devices signed in as this account were signed out'
    )
    expect((screen.getByLabelText('Current password') as HTMLInputElement).value).toBe('')
  })

  it('allows a passwordless account to set its first password', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'new' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    await waitFor(() => expect(changePassword).toHaveBeenCalledWith('', 'new'))
  })

  it('refuses a confirmation that does not match', async () => {
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old' } })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'other' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'The new passwords do not match'
    )
    expect(changePassword).not.toHaveBeenCalled()
  })

  it('shows the server refusal and keeps the fields', async () => {
    changePassword.mockRejectedValueOnce(new Error('Invalid user or password entered.'))
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'wrong' } })
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'new' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save password' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Invalid user or password entered.'
    )
    expect((screen.getByLabelText('New password') as HTMLInputElement).value).toBe('new')
  })
})
