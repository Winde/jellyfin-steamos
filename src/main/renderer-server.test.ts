import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startRendererServer, type RendererServer } from './renderer-server'

let directory = ''
let server: RendererServer | null = null

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'jellyfin-renderer-'))
  mkdirSync(join(directory, 'assets'))
  writeFileSync(join(directory, 'index.html'), '<!doctype html><title>Jellyfin TV</title>')
  writeFileSync(join(directory, 'assets', 'app.js'), 'console.log("app")')
})

afterEach(async () => {
  await server?.close()
  server = null
  rmSync(directory, { recursive: true, force: true })
})

describe('renderer loopback server', () => {
  it('serves the built index and its assets', async () => {
    server = await startRendererServer(directory)

    const index = await fetch(`${server.url}/`)
    expect(index.status).toBe(200)
    expect(index.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(index.headers.get('cache-control')).toBe('no-cache')
    expect(await index.text()).toContain('Jellyfin TV')

    const asset = await fetch(`${server.url}/assets/app.js`)
    expect(asset.status).toBe(200)
    expect(asset.headers.get('content-type')).toBe('text/javascript; charset=utf-8')
    expect(asset.headers.get('cache-control')).toContain('immutable')
  })

  it('answers HEAD without a body and refuses other methods', async () => {
    server = await startRendererServer(directory)

    const head = await fetch(`${server.url}/assets/app.js`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe('18')

    const post = await fetch(`${server.url}/index.html`, { method: 'POST' })
    expect(post.status).toBe(405)
  })

  it('never serves a file outside the renderer root', async () => {
    server = await startRendererServer(directory)

    const escape = await fetch(`${server.url}/..%2Fpackage.json`)
    expect(escape.status).toBe(403)
    expect(await escape.text()).not.toContain('jellyfin-tv')
  })

  it('binds to loopback only', async () => {
    server = await startRendererServer(directory)
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  })
})
