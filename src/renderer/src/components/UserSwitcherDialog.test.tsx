// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JellyfinApi, PublicUser, SessionInfo } from '@shared/types'
import { UserSwitcherDialog } from './UserSwitcherDialog'

const session: SessionInfo = {
  signedIn: true,
  server: {
    url: 'http://media.local:8096',
    name: 'Living Room',
    version: '10.10.7',
    id: 'server-1'
  },
  user: { id: 'u1', name: 'Carlo', serverName: 'Living Room' },
  storage: 'keyring'
}

const people: PublicUser[] = [
  { id: 'u1', name: 'Carlo' },
  { id: 'u2', name: 'Ada', lastLogin: '2026-11-30T20:00:00Z' },
  { id: 'u3', name: 'Kids' }
]

let users: ReturnType<typeof vi.fn>
let switchUser: ReturnType<typeof vi.fn>
let signIn: ReturnType<typeof vi.fn>

function mount(sessionInfo: SessionInfo = session): {
  onClose: ReturnType<typeof vi.fn>
  onSwitched: ReturnType<typeof vi.fn>
} {
  const onClose = vi.fn()
  const onSwitched = vi.fn()
  render(
    <UserSwitcherDialog session={sessionInfo} onClose={onClose} onSwitched={onSwitched} />
  )
  return { onClose, onSwitched }
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  users = vi.fn(async () => people)
  switchUser = vi.fn(async () => ({
    ...session,
    user: { id: 'u2', name: 'Ada', serverName: 'Living Room' }
  }))
  signIn = vi.fn(async () => ({
    ...session,
    user: { id: 'u4', name: 'Sam', serverName: 'Living Room' }
  }))
  window.jellyfin = {
    auth: { users, switchUser, signIn }
  } as unknown as JellyfinApi
})

afterEach(() => {
  cleanup()
})

describe('UserSwitcherDialog', () => {
  it('lists the server accounts and marks the signed-in one', async () => {
    mount()

    expect(await screen.findByText('Ada')).toBeTruthy()
    expect(screen.getByText('Carlo')).toBeTruthy()
    expect(screen.getByText('Kids')).toBeTruthy()
    expect(screen.getByText('Current')).toBeTruthy()
    expect(screen.getByText('Signed in')).toBeTruthy()
  })

  it('keeps the signed-in account picture when the public list leaves it out', async () => {
    users.mockResolvedValueOnce([{ id: 'u2', name: 'Ada' }])
    mount({
      ...session,
      user: { ...session.user!, imageTag: 'session-tag' }
    })

    await screen.findByText('Ada')
    const current = document.querySelector<HTMLButtonElement>('[aria-current="true"]')
    expect(current?.querySelector('img')?.getAttribute('src')).toContain('tag=session-tag')
  })

  it('closes without signing out when the current account is chosen', async () => {
    const { onClose, onSwitched } = mount()

    fireEvent.click(await screen.findByText('Carlo'))

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(switchUser).not.toHaveBeenCalled()
    expect(onSwitched).not.toHaveBeenCalled()
  })

  it('asks for the password and switches only after the server accepts it', async () => {
    const { onSwitched } = mount()

    fireEvent.click(await screen.findByText('Ada'))
    expect(screen.getByText('Sign in as Ada')).toBeTruthy()
    expect(screen.getByText(/Carlo stays signed in until this account is accepted/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }))

    await waitFor(() => expect(switchUser).toHaveBeenCalledWith('u2', 'secret'))
    expect(onSwitched).toHaveBeenCalledTimes(1)
    expect(onSwitched.mock.calls[0][0]).toMatchObject({
      signedIn: true,
      user: { id: 'u2', name: 'Ada' }
    })
  })

  it('stays on the password step and reports a refusal', async () => {
    switchUser.mockRejectedValueOnce(new Error('Invalid user or password'))
    const { onSwitched } = mount()

    fireEvent.click(await screen.findByText('Ada'))
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }))

    expect((await screen.findByRole('alert')).textContent).toContain('Invalid user or password')
    expect(screen.getByText('Sign in as Ada')).toBeTruthy()
    expect(onSwitched).not.toHaveBeenCalled()
  })

  it('returns to the account list without touching the session', async () => {
    const { onClose } = mount()

    fireEvent.click(await screen.findByText('Ada'))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(await screen.findByText('Carlo')).toBeTruthy()
    expect(switchUser).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('signs in with a typed username for an account the list does not show', async () => {
    const { onSwitched } = mount()

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with a username' }))
    expect(screen.getByRole('heading', { name: 'Sign in with a username' })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: ' sam ' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith('http://media.local:8096', 'sam', 'secret')
    )
    expect(onSwitched).toHaveBeenCalledTimes(1)
    expect(onSwitched.mock.calls[0][0]).toMatchObject({ user: { name: 'Sam' } })
  })

  it('keeps the dialog open when a typed sign-in is refused', async () => {
    signIn.mockRejectedValueOnce(new Error('Invalid user or password'))
    const { onClose, onSwitched } = mount()

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with a username' }))
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'sam' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect((await screen.findByRole('alert')).textContent).toContain('Invalid user or password')
    expect(screen.getByRole('heading', { name: 'Sign in with a username' })).toBeTruthy()
    expect(onSwitched).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('allows an account with no password from the manual form', async () => {
    const { onSwitched } = mount()

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with a username' }))
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'sam' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith('http://media.local:8096', 'sam', '')
    )
    expect(onSwitched).toHaveBeenCalledTimes(1)
  })

  it('returns from the manual form to the account list', async () => {
    const { onClose } = mount()

    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with a username' }))
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(await screen.findByText('Carlo')).toBeTruthy()
    expect(signIn).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('offers a retry when the account list cannot be read', async () => {
    users.mockRejectedValueOnce(new Error('Server unavailable'))
    mount()

    expect(await screen.findByText('Server unavailable')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByText('Ada')).toBeTruthy()
    expect(users).toHaveBeenCalledTimes(2)
  })
})
