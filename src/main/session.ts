import { app, safeStorage } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { CredentialStorage, ServerInfo, SessionInfo, UserInfo } from '@shared/types'

export interface StoredSession {
  serverUrl: string
  serverId: string
  serverName: string
  serverVersion: string
  userId: string
  userName: string
  /** Last known server policy; refreshed from /Users/Me on launch. */
  isAdministrator?: boolean
  /** The account may attach subtitles from the server's providers. */
  canManageSubtitles?: boolean
  /** Profile image tag from the server, refreshed with the user. */
  imageTag?: string | null
  token: string
  deviceId: string
}

interface Envelope {
  version: number
  encrypted: boolean
  data: string
}

const SESSION_VERSION = 1

/**
 * The one account this install is signed in to. The token is encrypted with
 * Electron's safeStorage when the OS can provide a key; otherwise it falls back
 * to plaintext and the UI says so.
 */
export class SessionStore {
  private cached: StoredSession | null | undefined

  constructor(private readonly directory: () => string = () => app.getPath('userData')) {}

  private sessionPath(): string {
    return join(this.directory(), 'session.bin')
  }

  private devicePath(): string {
    return join(this.directory(), 'device.json')
  }

  storage(): CredentialStorage {
    try {
      return safeStorage.isEncryptionAvailable() ? 'keyring' : 'plaintext'
    } catch {
      return 'unavailable'
    }
  }

  read(): StoredSession | null {
    if (this.cached !== undefined) return this.cached
    try {
      const raw = readFileSync(this.sessionPath(), 'utf8')
      const envelope = JSON.parse(raw) as Envelope
      if (envelope.version !== SESSION_VERSION || typeof envelope.data !== 'string') {
        this.cached = null
        return null
      }
      const json = envelope.encrypted
        ? safeStorage.decryptString(Buffer.from(envelope.data, 'base64'))
        : Buffer.from(envelope.data, 'base64').toString('utf8')
      const parsed = JSON.parse(json) as StoredSession
      if (!parsed.serverUrl || !parsed.token || !parsed.userId) {
        this.cached = null
        return null
      }
      this.cached = parsed
      return parsed
    } catch {
      this.cached = null
      return null
    }
  }

  save(session: StoredSession): void {
    this.cached = session
    try {
      const target = this.sessionPath()
      mkdirSync(dirname(target), { recursive: true })
      const json = JSON.stringify(session)
      const encrypted = this.storage() === 'keyring'
      const envelope: Envelope = {
        version: SESSION_VERSION,
        encrypted,
        data: encrypted
          ? safeStorage.encryptString(json).toString('base64')
          : Buffer.from(json, 'utf8').toString('base64')
      }
      const temporary = `${target}.tmp`
      writeFileSync(temporary, JSON.stringify(envelope), { mode: 0o600 })
      renameSync(temporary, target)
    } catch {
      // A read-only home directory is not worth failing sign-in over.
    }
  }

  clear(): void {
    this.cached = null
    try {
      rmSync(this.sessionPath(), { force: true })
      rmSync(`${this.sessionPath()}.tmp`, { force: true })
    } catch {
      // Best effort.
    }
  }

  /** Stable per-install id, created before the first sign-in. */
  deviceId(): string {
    const existing = this.read()?.deviceId
    if (existing) return existing
    try {
      const raw = JSON.parse(readFileSync(this.devicePath(), 'utf8')) as { deviceId?: string }
      if (raw.deviceId) return raw.deviceId
    } catch {
      // Create one below.
    }
    const deviceId = randomUUID()
    try {
      mkdirSync(dirname(this.devicePath()), { recursive: true })
      writeFileSync(this.devicePath(), JSON.stringify({ deviceId }), { mode: 0o600 })
    } catch {
      // The id still works for this run.
    }
    return deviceId
  }

  info(session = this.read()): SessionInfo {
    return {
      signedIn: Boolean(session),
      server: session ? serverInfo(session) : null,
      user: session ? userInfo(session) : null,
      storage: this.storage()
    }
  }
}

export function serverInfo(session: StoredSession): ServerInfo {
  return {
    url: session.serverUrl,
    name: session.serverName,
    version: session.serverVersion,
    id: session.serverId
  }
}

export function userInfo(session: StoredSession): UserInfo {
  return {
    id: session.userId,
    name: session.userName,
    serverName: session.serverName,
    isAdministrator: session.isAdministrator === true,
    canManageSubtitles: session.isAdministrator === true || session.canManageSubtitles === true,
    imageTag: session.imageTag ?? null
  }
}
