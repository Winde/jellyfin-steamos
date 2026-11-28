import { connect, type Socket } from 'node:net'

export interface MpvMessage {
  event?: string
  request_id?: number
  error?: string
  data?: unknown
  name?: string
  reason?: string
  file_error?: string
  args?: unknown[]
  command?: unknown[]
  [key: string]: unknown
}

export interface MpvIpcOptions {
  connectTimeoutMs?: number
  onEvent?: (message: MpvMessage) => void
  onClose?: (error?: Error) => void
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export function parseMpvLine(line: string): MpvMessage | null {
  const text = line.trim()
  if (!text) return null
  try {
    const value = JSON.parse(text) as unknown
    return value && typeof value === 'object' ? (value as MpvMessage) : null
  } catch {
    return null
  }
}

/** Line-buffered JSON IPC to one mpv process. Never logs frames or URLs. */
export class MpvIpc {
  private buffer = ''
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private closed = false
  private closeNotified = false

  private constructor(
    private readonly socket: Socket,
    private readonly options: MpvIpcOptions
  ) {
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => this.receive(chunk))
    socket.on('error', (error) => this.handleClose(error))
    socket.on('close', () => this.handleClose())
  }

  static connect(socketPath: string, options: MpvIpcOptions = {}): Promise<MpvIpc> {
    const timeoutMs = options.connectTimeoutMs ?? 3000
    const deadline = Date.now() + timeoutMs

    return new Promise((resolve, reject) => {
      const attempt = (): void => {
        const socket = connect(socketPath)
        let settled = false
        const timer = setTimeout(() => {
          if (settled) return
          settled = true
          socket.destroy()
          reject(new Error('Timed out connecting to mpv.'))
        }, Math.max(0, deadline - Date.now()))
        socket.once('connect', () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(new MpvIpc(socket, options))
        })
        socket.once('error', () => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          socket.destroy()
          // The socket may not exist yet right after mpv starts.
          if (Date.now() < deadline) setTimeout(attempt, 50)
          else reject(new Error('Could not connect to mpv.'))
        })
      }
      attempt()
    })
  }

  command(args: unknown[], timeoutMs = 5000): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('mpv IPC is closed.'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`mpv command timed out: ${String(args[0])}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.socket.write(`${JSON.stringify({ command: args, request_id: id })}\n`)
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error('Could not write to mpv.'))
      }
    })
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.socket.destroy()
    this.rejectPending(new Error('mpv IPC was closed.'))
  }

  dispose(): void {
    this.close()
  }

  private receive(chunk: string): void {
    this.buffer += chunk
    let index = this.buffer.indexOf('\n')
    while (index >= 0) {
      const line = this.buffer.slice(0, index)
      this.buffer = this.buffer.slice(index + 1)
      this.dispatch(parseMpvLine(line))
      index = this.buffer.indexOf('\n')
    }
  }

  private dispatch(message: MpvMessage | null): void {
    if (!message) return
    if (typeof message.request_id === 'number') {
      const pending = this.pending.get(message.request_id)
      if (!pending) return
      this.pending.delete(message.request_id)
      clearTimeout(pending.timer)
      if (message.error && message.error !== 'success') {
        pending.reject(new Error(message.error))
      } else {
        pending.resolve(message.data)
      }
      return
    }
    if (message.event) {
      try {
        this.options.onEvent?.(message)
      } catch {
        // A listener must not break the IPC stream.
      }
    }
  }

  private handleClose(error?: Error): void {
    if (this.closed) return
    this.closed = true
    this.socket.destroy()
    this.rejectPending(error ?? new Error('mpv IPC closed.'))
    if (!this.closeNotified) {
      this.closeNotified = true
      this.options.onClose?.(error)
    }
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }
}
