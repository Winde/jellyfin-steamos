import { app, net } from 'electron'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { Readable } from 'node:stream'

interface Session {
  token: string
  sourceUrl: string
  audioIndex: number
  videoCodec: string | null
  channels: number
  playSessionId: string
  children: Set<ChildProcess>
}

function binaryName(): string {
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
}

function platformDir(): string | null {
  if (process.platform === 'win32') return 'win'
  if (process.platform === 'linux') return 'linux'
  return null
}

export class SidecarService {
  private binary: string | null | undefined
  private version: string | null = null
  private checked = false
  private ready = false
  private server: Server | null = null
  private port = 0
  private sessions = new Map<string, Session>()
  private readonly debug = process.env['JELLYFIN_DEBUG_SIDECAR'] === '1'

  private resolveBinary(): string | null {
    if (this.binary !== undefined) return this.binary
    const dir = platformDir()
    if (!dir) {
      this.binary = null
      return null
    }
    let candidate: string
    if (app.isPackaged) {
      candidate = join(process.resourcesPath, 'ffmpeg', binaryName())
    } else {
      candidate = join(app.getAppPath(), 'build', 'ffmpeg', dir, binaryName())
    }
    if (!existsSync(candidate)) {
      this.binary = null
      return null
    }
    if (process.platform === 'linux') {
      // AppImage mounts are read-only/possibly noexec; run a private copy.
      try {
        const targetDir = join(app.getPath('userData'), 'ffmpeg', app.getVersion())
        const target = join(targetDir, 'ffmpeg')
        if (!existsSync(target)) {
          mkdirSync(targetDir, { recursive: true })
          copyFileSync(candidate, target)
        }
        chmodSync(target, 0o700)
        candidate = target
      } catch {
        this.binary = null
        return null
      }
    }
    this.binary = candidate
    return candidate
  }

  available(): boolean {
    if (this.checked) return this.ready
    this.checked = true
    const binary = this.resolveBinary()
    if (!binary) return false
    try {
      const result = spawnSync(binary, ['-version'], {
        windowsHide: true,
        timeout: 8000,
        encoding: 'utf8'
      })
      if (result.status !== 0) return false
      this.version = String(result.stdout || '')
        .split(/\r?\n/)[0]
        .replace(/^ffmpeg version\s+/i, '')
        .split(/\s+/)[0]
        .slice(0, 80)
      this.ready = true
      return true
    } catch {
      return false
    }
  }

  info(): { available: boolean; version: string | null; platform: string } {
    const available = this.available()
    return { available, version: available ? this.version : null, platform: process.platform }
  }

  private async ensureServer(): Promise<number> {
    if (this.server && this.port) return this.port
    const server = createServer((request, response) => {
      void this.handle(request, response)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      server.close()
      throw new Error('Could not start the local audio server.')
    }
    this.server = server
    this.port = address.port
    return this.port
  }

  async start(options: {
    sourceUrl: string
    audioIndex: number
    videoCodec?: string | null
    channels?: number
    playSessionId: string
  }): Promise<{ url: string; token: string }> {
    if (!this.available()) throw new Error('The FFmpeg sidecar is not available.')
    const port = await this.ensureServer()
    const token = randomBytes(18).toString('hex')
    this.sessions.set(token, {
      token,
      sourceUrl: options.sourceUrl,
      audioIndex: options.audioIndex,
      videoCodec: options.videoCodec ?? null,
      channels: Math.max(2, Math.min(8, options.channels ?? 2)),
      playSessionId: options.playSessionId,
      children: new Set()
    })
    if (this.debug) {
      console.log('[sidecar] session', {
        audioIndex: options.audioIndex,
        videoCodec: options.videoCodec,
        channels: options.channels
      })
    }
    return { url: `http://127.0.0.1:${port}/s/${token}/stream`, token }
  }

  stop(playSessionId: string): void {
    for (const [token, session] of this.sessions) {
      if (session.playSessionId !== playSessionId) continue
      for (const child of session.children) this.kill(child)
      session.children.clear()
      this.sessions.delete(token)
    }
  }

  stopAll(): void {
    for (const session of this.sessions.values()) {
      for (const child of session.children) this.kill(child)
      session.children.clear()
    }
    this.sessions.clear()
    this.server?.close()
    this.server = null
    this.port = 0
  }

  private kill(child: ChildProcess): void {
    if (child.killed) return
    try {
      child.kill('SIGKILL')
    } catch {
      // Already gone.
    }
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${this.port}`)
    const match = /^\/s\/([0-9a-f]+)\/(source|stream)$/.exec(url.pathname)
    if (!match) {
      response.writeHead(404)
      response.end()
      return
    }
    const session = this.sessions.get(match[1])
    if (!session) {
      response.writeHead(404)
      response.end()
      return
    }
    if (match[2] === 'source') {
      await this.proxySource(request, response, session)
      return
    }
    this.stream(request, response, session, url)
  }

  private async proxySource(
    request: IncomingMessage,
    response: ServerResponse,
    session: Session
  ): Promise<void> {
    const range = request.headers.range
    try {
      const source = await net.fetch(session.sourceUrl, {
        headers: range ? { Range: range } : {}
      })
      if (!source.ok && source.status !== 206) {
        response.writeHead(502)
        response.end()
        return
      }
      const headers: Record<string, string> = {
        'Content-Type': source.headers.get('content-type') ?? 'application/octet-stream',
        'Cache-Control': 'no-store'
      }
      for (const [key, value] of [
        ['content-length', 'Content-Length'],
        ['content-range', 'Content-Range'],
        ['accept-ranges', 'Accept-Ranges']
      ] as const) {
        const header = source.headers.get(key)
        if (header) headers[value] = header
      }
      response.writeHead(source.status, headers)
      if (!source.body) {
        response.end()
        return
      }
      const body = Readable.fromWeb(source.body as never)
      body.on('error', () => response.destroy())
      response.on('close', () => body.destroy())
      body.pipe(response)
    } catch {
      response.writeHead(502)
      response.end()
    }
  }

  private stream(
    request: IncomingMessage,
    response: ServerResponse,
    session: Session,
    url: URL
  ): void {
    const binary = this.resolveBinary()
    if (!binary) {
      response.writeHead(503)
      response.end()
      return
    }
    const nextStart = Math.max(0, Number(url.searchParams.get('start') ?? 0) || 0)
    const source = `http://127.0.0.1:${this.port}/s/${session.token}/source`
    if (this.debug) console.log('[sidecar] stream', { start: nextStart, audioIndex: session.audioIndex })
    const audioBitrate = session.channels > 2 ? '448k' : '192k'
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      ...(nextStart > 0 ? ['-ss', String(nextStart)] : []),
      '-i',
      source,
      '-map',
      '0:V:0',
      '-map',
      `0:${session.audioIndex}`,
      '-c:v',
      'copy',
      // HEVC in fragmented MP4 needs the hvc1 tag for Chromium; FFmpeg's
      // default hev1 is rejected by some builds.
      ...(session.videoCodec?.toLowerCase() === 'hevc' ? ['-tag:v', 'hvc1'] : []),
      '-c:a',
      'aac',
      '-b:a',
      audioBitrate,
      '-ac',
      String(session.channels),
      '-avoid_negative_ts',
      'make_zero',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-f',
      'mp4',
      'pipe:1'
    ]
    response.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store',
      'Accept-Ranges': 'none'
    })
    const child = spawn(binary, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    session.children.add(child)
    const cleanup = (): void => {
      this.kill(child)
      session.children.delete(child)
    }
    response.on('close', cleanup)
    request.on('aborted', cleanup)
    child.on('error', () => {
      cleanup()
      if (!response.destroyed) response.destroy()
    })
    child.on('exit', (code) => {
      session.children.delete(child)
      if (this.debug) console.log('[sidecar] ffmpeg exit', code)
      if (code && code !== 0) {
        if (!response.destroyed) response.destroy()
        return
      }
      if (!response.writableEnded) response.end()
    })
    if (this.debug) {
      child.stderr?.on('data', () => {
        // The exit code below is enough to diagnose the stream without
        // exposing a source URL or a token in FFmpeg's diagnostics.
      })
    } else {
      child.stderr?.on('data', () => {
        // FFmpeg diagnostics are intentionally not written to the renderer or
        // the repo. A failed stream surfaces as a player error.
      })
    }
    child.stdout?.pipe(response)
  }
}

export const sidecar = new SidecarService()

app.on('before-quit', () => sidecar.stopAll())
