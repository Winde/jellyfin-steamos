import { WebSocket } from 'ws'
import type { SessionStore } from '../session'
import { authHeader } from './auth'

const KEEP_ALIVE_MS = 30_000
const CONTENT_DEBOUNCE_MS = 1_500
const RECONNECT_DELAYS = [2_000, 5_000, 10_000, 30_000]

/** Build the Jellyfin WebSocket URL without losing a server base path. */
export function socketUrl(serverUrl: string, deviceId: string): string {
  const url = new URL(serverUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/socket`
  url.search = ''
  url.searchParams.set('deviceId', deviceId)
  return url.toString()
}

export function parseSocketMessage(raw: unknown): { type: string; data: unknown } | null {
  const text =
    typeof raw === 'string'
      ? raw
      : Array.isArray(raw)
        ? Buffer.concat(raw).toString('utf8')
        : Buffer.isBuffer(raw)
          ? raw.toString('utf8')
          : raw instanceof ArrayBuffer
            ? Buffer.from(raw).toString('utf8')
            : null
  if (!text) return null
  try {
    const message = JSON.parse(text) as { MessageType?: unknown; Data?: unknown }
    if (typeof message.MessageType !== 'string' || !message.MessageType) return null
    return { type: message.MessageType, data: message.Data }
  } catch {
    return null
  }
}

/**
 * New content is announced by `LibraryChanged`. Jellyfin batches it after a
 * library scan, so it is not per-item and can be a few seconds late.
 */
export function isContentMessage(type: string): boolean {
  return type === 'LibraryChanged'
}

interface EventsOptions {
  session: SessionStore
  /** Clear caches and tell the renderer to re-read its current screens. */
  onContentChanged: () => void
  debug?: boolean
}

/**
 * One Jellyfin `/socket` connection for the signed-in account.
 *
 * The WebSocket lives in the main process: the access token stays out of the
 * renderer, and every screen shares one connection. It reconnects with backoff
 * after network or server restarts and is stopped on sign-out.
 *
 * Jellyfin 10.11 requires the MediaBrowser Authorization header on the
 * WebSocket handshake; `api_key` alone returns 403. `ws` is used instead of
 * Node's WebSocket because the standard constructor cannot send headers.
 */
export class JellyfinEvents {
  private socket: WebSocket | null = null
  private keepAliveTimer: ReturnType<typeof setTimeout> | null = null
  private contentTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private stopped = true

  constructor(private readonly options: EventsOptions) {}

  start(): void {
    if (!this.stopped && (this.socket || this.reconnectTimer)) return
    this.stopped = false
    this.clearReconnect()
    this.connect()
  }

  restart(): void {
    this.stop()
    this.start()
  }

  stop(): void {
    this.stopped = true
    this.clearReconnect()
    this.clearKeepAlive()
    if (this.contentTimer) {
      clearTimeout(this.contentTimer)
      this.contentTimer = null
    }
    const socket = this.socket
    this.socket = null
    if (socket) {
      try {
        socket.terminate()
      } catch {
        // Already closed.
      }
    }
  }

  private connect(): void {
    if (this.stopped) return
    const session = this.options.session.read()
    if (!session) return
    let socket: WebSocket
    const url = socketUrl(session.serverUrl, session.deviceId)
    try {
      socket = new WebSocket(url, {
        headers: { Authorization: authHeader(session.deviceId, session.token) }
      })
    } catch (error) {
      this.log(`open failed: ${error instanceof Error ? error.message : String(error)}`)
      this.scheduleReconnect()
      return
    }
    this.socket = socket
    try {
      const target = new URL(url)
      this.log(`connecting ${target.host}${target.pathname}`)
    } catch {
      this.log('connecting')
    }
    socket.on('open', () => {
      if (this.socket !== socket) return
      this.reconnectAttempt = 0
      this.log('open')
      this.scheduleKeepAlive()
    })
    socket.on('message', (data) => {
      if (this.socket !== socket) return
      const message = parseSocketMessage(data)
      if (!message) return
      if (message.type === 'ForceKeepAlive') {
        this.scheduleKeepAlive()
        return
      }
      if (isContentMessage(message.type)) {
        this.log('library changed')
        this.scheduleContentRefresh()
      }
    })
    socket.on('error', (error) => {
      if (this.socket !== socket) return
      this.log(`error: ${error.message}`)
    })
    socket.on('close', (code, reason) => {
      if (this.socket !== socket) return
      this.socket = null
      this.clearKeepAlive()
      this.log(`closed (${code}${reason.length ? `: ${reason.toString()}` : ''})`)
      this.scheduleReconnect()
    })
  }

  private scheduleContentRefresh(): void {
    if (this.contentTimer) clearTimeout(this.contentTimer)
    this.contentTimer = setTimeout(() => {
      this.contentTimer = null
      if (!this.stopped) this.options.onContentChanged()
    }, CONTENT_DEBOUNCE_MS)
  }

  private scheduleKeepAlive(): void {
    this.clearKeepAlive()
    this.keepAliveTimer = setTimeout(() => {
      this.keepAliveTimer = null
      const socket = this.socket
      if (socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ MessageType: 'KeepAlive' }))
        } catch {
          // The close handler will reconnect.
        }
      }
      if (socket) this.scheduleKeepAlive()
    }, KEEP_ALIVE_MS)
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return
    const delay = RECONNECT_DELAYS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS.length - 1)]
    this.reconnectAttempt += 1
    this.log(`reconnect in ${delay}ms`)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
  }

  private clearReconnect(): void {
    if (!this.reconnectTimer) return
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
  }

  private clearKeepAlive(): void {
    if (!this.keepAliveTimer) return
    clearTimeout(this.keepAliveTimer)
    this.keepAliveTimer = null
  }

  private log(message: string): void {
    if (this.options.debug) console.log(`[events] ${message}`)
  }
}
