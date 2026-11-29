import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { safeStorage } from 'electron'

interface Envelope {
  version: number
  encrypted: boolean
  data: string
}

const SECRETS_VERSION = 1

/**
 * Small named secret store for API keys that must not live in settings.json,
 * logs or the renderer. Same envelope and fallback as the session store: the OS
 * keyring when Electron can provide one, base64 plaintext when it cannot.
 */
export class SecretStore {
  private loaded: Record<string, string> | null = null

  constructor(private readonly directory: () => string) {}

  private path(): string {
    return join(this.directory(), 'secrets.bin')
  }

  storage(): 'keyring' | 'plaintext' {
    try {
      return safeStorage.isEncryptionAvailable() ? 'keyring' : 'plaintext'
    } catch {
      return 'plaintext'
    }
  }

  private read(): Record<string, string> {
    if (this.loaded) return this.loaded
    try {
      const envelope = JSON.parse(readFileSync(this.path(), 'utf8')) as Envelope
      if (envelope.version !== SECRETS_VERSION || typeof envelope.data !== 'string') {
        this.loaded = {}
        return this.loaded
      }
      const json = envelope.encrypted
        ? safeStorage.decryptString(Buffer.from(envelope.data, 'base64'))
        : Buffer.from(envelope.data, 'base64').toString('utf8')
      const parsed = JSON.parse(json) as Record<string, unknown>
      const secrets: Record<string, string> = {}
      for (const [name, value] of Object.entries(parsed)) {
        if (typeof value === 'string' && value) secrets[name] = value
      }
      this.loaded = secrets
      return secrets
    } catch {
      this.loaded = {}
      return this.loaded
    }
  }

  get(name: string): string | null {
    return this.read()[name] ?? null
  }

  has(name: string): boolean {
    return Boolean(this.get(name))
  }

  set(name: string, value: string | null): void {
    const secrets = { ...this.read() }
    if (value && value.trim()) secrets[name] = value.trim()
    else delete secrets[name]
    this.loaded = secrets
    this.write()
  }

  clear(): void {
    this.loaded = {}
    try {
      rmSync(this.path(), { force: true })
      rmSync(`${this.path()}.tmp`, { force: true })
    } catch {
      // Best effort.
    }
  }

  private write(): void {
    if (!this.loaded) return
    try {
      const target = this.path()
      mkdirSync(dirname(target), { recursive: true })
      const json = JSON.stringify(this.loaded)
      const encrypted = this.storage() === 'keyring'
      const envelope: Envelope = {
        version: SECRETS_VERSION,
        encrypted,
        data: encrypted
          ? safeStorage.encryptString(json).toString('base64')
          : Buffer.from(json, 'utf8').toString('base64')
      }
      const temporary = `${target}.tmp`
      writeFileSync(temporary, JSON.stringify(envelope), { mode: 0o600 })
      renameSync(temporary, target)
    } catch {
      // Keep the in-memory value.
    }
  }
}
