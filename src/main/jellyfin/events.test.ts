import { describe, expect, it } from 'vitest'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { WebSocketServer } from 'ws'
import type { SessionStore } from '../session'
import { JellyfinEvents, isContentMessage, parseSocketMessage, socketUrl } from './events'

describe('Jellyfin socket helpers', () => {
  it('builds a ws URL, keeps a server base path and adds the device', () => {
    expect(socketUrl('http://media.local:8096/base', 'device-1')).toBe(
      'ws://media.local:8096/base/socket?deviceId=device-1'
    )
    expect(socketUrl('https://media.example.com', 'device-1')).toBe(
      'wss://media.example.com/socket?deviceId=device-1'
    )
  })

  it('parses Jellyfin frames and ignores malformed ones', () => {
    expect(parseSocketMessage('{"MessageType":"LibraryChanged","Data":{}}')).toEqual({
      type: 'LibraryChanged',
      data: {}
    })
    expect(parseSocketMessage('{"MessageType":""}')).toBeNull()
    expect(parseSocketMessage('not json')).toBeNull()
  })

  it('only treats library changes as content updates', () => {
    expect(isContentMessage('LibraryChanged')).toBe(true)
    expect(isContentMessage('UserDataChanged')).toBe(false)
    expect(isContentMessage('KeepAlive')).toBe(false)
  })

  it('notifies once for a LibraryChanged frame and ignores other events', async () => {
    const server = new WebSocketServer({ port: 0 })
    await once(server, 'listening')
    const port = (server.address() as AddressInfo).port
    let changes = 0
    const events = new JellyfinEvents({
      session: {
        read: () => ({
          serverUrl: `http://127.0.0.1:${port}`,
          token: 'token',
          deviceId: 'device'
        })
      } as unknown as SessionStore,
      onContentChanged: () => {
        changes += 1
      }
    })
    try {
      const connected = once(server, 'connection')
      events.start()
      const [socket] = await connected
      socket.send(JSON.stringify({ MessageType: 'UserDataChanged', Data: {} }))
      socket.send(JSON.stringify({ MessageType: 'LibraryChanged', Data: { ItemsAdded: [] } }))
      await new Promise((resolve) => setTimeout(resolve, 1_700))
      expect(changes).toBe(1)
    } finally {
      events.stop()
      server.close()
    }
  })
})
