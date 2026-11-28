import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MpvIpc, parseMpvLine, type MpvMessage } from './mpv-ipc'

let server: Server | null = null
let ipc: MpvIpc | null = null
let directory: string | null = null

afterEach(() => {
  ipc?.close()
  ipc = null
  server?.close()
  server = null
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = null
})

function listen(onCommand: (socket: Socket, message: MpvMessage) => void): Promise<string> {
  directory = mkdtempSync(join(tmpdir(), 'jellyfin-mpv-'))
  const socketPath = join(directory, 'mpv.sock')
  server = createServer((socket) => {
    let buffer = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        const message = parseMpvLine(line)
        if (message) onCommand(socket, message)
        index = buffer.indexOf('\n')
      }
    })
  })
  return new Promise((resolve) => {
    server?.listen(socketPath, () => resolve(socketPath))
  })
}

function reply(socket: Socket, message: MpvMessage, data?: unknown, error = 'success'): void {
  socket.write(`${JSON.stringify({ request_id: message.request_id, error, data })}\n`)
}

describe('mpv JSON IPC', () => {
  it('parses complete JSON lines and ignores noise', () => {
    expect(parseMpvLine('{"event":"file-loaded"}')).toEqual({ event: 'file-loaded' })
    expect(parseMpvLine('not json')).toBeNull()
    expect(parseMpvLine('   ')).toBeNull()
  })

  it('matches command replies and forwards events', async () => {
    const events: MpvMessage[] = []
    const socketPath = await listen((socket, message) => {
      if (message.command?.[0] === 'hang') return
      if (message.command?.[0] === 'fail') {
        reply(socket, message, undefined, 'property unavailable')
        return
      }
      reply(socket, message, 'value')
      socket.write(`${JSON.stringify({ event: 'client-message', args: ['ping'] })}\n`)
    })
    ipc = await MpvIpc.connect(socketPath, {
      connectTimeoutMs: 1000,
      onEvent: (message) => events.push(message)
    })

    expect(await ipc.command(['get_property', 'time-pos'], 1000)).toBe('value')
    await vi.waitFor(() => {
      expect(events.some((event) => event.event === 'client-message')).toBe(true)
    })
    await expect(ipc.command(['fail'], 1000)).rejects.toThrow('property unavailable')
    await expect(ipc.command(['hang'], 50)).rejects.toThrow(/timed out/)
  })

  it('rejects after the connect timeout when no socket exists', async () => {
    directory = mkdtempSync(join(tmpdir(), 'jellyfin-mpv-'))
    await expect(
      MpvIpc.connect(join(directory, 'missing.sock'), { connectTimeoutMs: 150 })
    ).rejects.toThrow(/connect to mpv/i)
  })
})
