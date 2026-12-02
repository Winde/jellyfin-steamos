import { describe, expect, it, vi } from 'vitest'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { SessionInfo } from '@shared/types'
import type { HomeStore, PageStore } from '../cache'
import type { SettingsStore } from '../settings'
import type { SessionStore, StoredSession } from '../session'
import type { WatchingStore } from '../watching'
import { JellyfinClient } from './client'

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  screen: {
    getPrimaryDisplay: () => ({
      size: { width: 1920, height: 1080 },
      scaleFactor: 1
    })
  },
  app: { getPath: () => tmpdir() },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.from(''),
    decryptString: () => ''
  }
}))

const serverUrl = 'http://media.local:8096'

const signedIn: StoredSession = {
  serverUrl,
  serverId: 'server-1',
  serverName: 'Living Room',
  serverVersion: '10.10.7',
  userId: 'u1',
  userName: 'Carlo',
  isAdministrator: false,
  token: 'token-carlo',
  deviceId: 'device-1'
}

const publicUsers = [
  { Id: 'u1', Name: 'Carlo', HasPassword: true, LastLoginDate: '2026-11-30T20:00:00Z' },
  { Id: 'u2', Name: 'Ada', HasPassword: true },
  { Id: 'u3', Name: 'Kids' },
  { Id: 'broken' }
]

const adaAuth = {
  AccessToken: 'token-ada',
  User: {
    Id: 'u2',
    Name: 'Ada',
    ServerId: 'server-1',
    ServerName: 'Living Room',
    Policy: { IsAdministrator: true }
  }
}

interface Harness {
  client: JellyfinClient
  state: { session: StoredSession | null }
  calls: { url: string; init?: RequestInit }[]
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function harness(overrides: { authenticate?: () => Response } = {}): Harness {
  const state = { session: signedIn as StoredSession | null }
  const calls: { url: string; init?: RequestInit }[] = []

  const session = {
    read: () => state.session,
    save: (next: StoredSession) => {
      state.session = next
    },
    clear: () => {
      state.session = null
    },
    deviceId: () => 'device-1',
    storage: () => 'keyring',
    info: (current = state.session): SessionInfo => ({
      signedIn: Boolean(current),
      server: current
        ? {
            url: current.serverUrl,
            name: current.serverName,
            version: current.serverVersion,
            id: current.serverId
          }
        : null,
      user: current
        ? {
            id: current.userId,
            name: current.userName,
            serverName: current.serverName,
            isAdministrator: current.isAdministrator
          }
        : null,
      storage: 'keyring'
    })
  }

  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    calls.push({ url, init })
    const path = new URL(url).pathname
    if (path === '/System/Info/Public') {
      return json({ Id: 'server-1', ServerName: 'Living Room', Version: '10.10.7' })
    }
    if (path === '/Users/Public') return json(publicUsers)
    if (path === '/Users/AuthenticateByName') {
      return overrides.authenticate ? overrides.authenticate() : json(adaAuth)
    }
    if (path === '/Sessions/Logout') return new Response(null, { status: 204 })
    return json({ message: 'not found' }, 404)
  }

  const client = new JellyfinClient({
    session: session as unknown as SessionStore,
    settings: { get: vi.fn() } as unknown as SettingsStore,
    watching: { ids: () => [] } as unknown as WatchingStore,
    homeStore: { clear: vi.fn() } as unknown as HomeStore,
    pageStore: { clear: vi.fn() } as unknown as PageStore,
    progressPath: join(tmpdir(), 'jellyfin-client-users-test-progress.json'),
    fetchImpl
  })

  return { client, state, calls }
}

function headerOf(call: { init?: RequestInit }): string {
  return new Headers(call.init?.headers).get('Authorization') ?? ''
}

describe('JellyfinClient accounts', () => {
  it('maps the public user list and drops entries without an id or name', async () => {
    const { client } = harness()

    await expect(client.users()).resolves.toEqual([
      {
        id: 'u1',
        name: 'Carlo',
        imageTag: null,
        hasPassword: true,
        lastLogin: '2026-11-30T20:00:00Z'
      },
      { id: 'u2', name: 'Ada', imageTag: null, hasPassword: true, lastLogin: null },
      { id: 'u3', name: 'Kids', imageTag: null, hasPassword: undefined, lastLogin: null }
    ])
  })

  it('signs in as the chosen account, then revokes the previous token', async () => {
    const { client, state, calls } = harness()

    const status = await client.switchUser('u2', 'secret')

    expect(status.user).toMatchObject({ id: 'u2', name: 'Ada', isAdministrator: true })
    expect(state.session).toMatchObject({
      userId: 'u2',
      userName: 'Ada',
      token: 'token-ada',
      deviceId: 'device-1',
      serverUrl
    })

    const authenticate = calls.find((call) => call.url.endsWith('/Users/AuthenticateByName'))
    expect(JSON.parse(String(authenticate?.init?.body))).toEqual({
      Username: 'Ada',
      Pw: 'secret'
    })

    // The logout is fire-and-forget; let its promise chain run.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const logout = calls.find((call) => call.url.endsWith('/Sessions/Logout'))
    expect(logout).toBeDefined()
    expect(headerOf(logout!)).toContain('Token="token-carlo"')
  })

  it('keeps the current account when the password is refused', async () => {
    const { client, state, calls } = harness({
      authenticate: () => json({ message: 'Invalid user or password' }, 401)
    })

    await expect(client.switchUser('u2', 'wrong')).rejects.toThrow('Invalid user or password')

    expect(state.session).toBe(signedIn)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls.some((call) => call.url.endsWith('/Sessions/Logout'))).toBe(false)
  })

  it('refuses a session for a different account than the one chosen', async () => {
    const { client, state } = harness({
      authenticate: () =>
        json({
          AccessToken: 'token-other',
          User: { Id: 'u3', Name: 'Kids' }
        })
    })

    await expect(client.switchUser('u2', 'secret')).rejects.toThrow(
      'The server signed in a different account.'
    )
    expect(state.session).toBe(signedIn)
  })

  it('does not authenticate an account the server no longer lists', async () => {
    const { client, state, calls } = harness()

    await expect(client.switchUser('missing', 'secret')).rejects.toThrow(
      'That account is not available on this server.'
    )
    expect(state.session).toBe(signedIn)
    expect(calls.some((call) => call.url.endsWith('/Users/AuthenticateByName'))).toBe(false)
  })

  it('replaces the session only after a manual sign-in succeeds', async () => {
    const { client, state, calls } = harness()

    await client.signIn(serverUrl, 'Ada', 'secret')

    expect(state.session).toMatchObject({
      userId: 'u2',
      userName: 'Ada',
      token: 'token-ada',
      deviceId: 'device-1'
    })

    await new Promise((resolve) => setTimeout(resolve, 0))
    const logout = calls.find((call) => call.url.endsWith('/Sessions/Logout'))
    expect(logout).toBeDefined()
    expect(headerOf(logout!)).toContain('Token="token-carlo"')
  })

  it('keeps the current account when a manual sign-in is refused', async () => {
    const { client, state, calls } = harness({
      authenticate: () => json({ message: 'Invalid user or password' }, 401)
    })

    await expect(client.signIn(serverUrl, 'Ada', 'wrong')).rejects.toThrow()

    expect(state.session).toBe(signedIn)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls.some((call) => call.url.endsWith('/Sessions/Logout'))).toBe(false)
  })

  it('treats choosing the signed-in account as a no-op', async () => {
    const { client, state, calls } = harness()

    await expect(client.switchUser('u1', '')).resolves.toMatchObject({
      user: { id: 'u1', name: 'Carlo' }
    })
    expect(state.session).toBe(signedIn)
    expect(calls).toHaveLength(0)
  })
})
