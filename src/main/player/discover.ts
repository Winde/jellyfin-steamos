import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type MpvKind = 'native' | 'flatpak'

export interface MpvCommand {
  kind: MpvKind
  path: string
  version: string
  displayName: string
  /** SDL2 gamepad support is a build option; passing the flag otherwise aborts mpv. */
  gamepad: boolean
}

const FLATPAK_APP = 'io.mpv.Mpv'
const PROBE_TIMEOUT_MS = 2000

function executable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** mpv prints `mpv v0.38.0` (or a distro suffix) on its first version line. */
export function parseMpvVersion(output: string): string | null {
  const match = output.match(/^\s*mpv\s+v?([^\s]+)/im)
  return match ? match[1] : null
}

export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const path = env['PATH']
  if (!path) return null
  for (const directory of path.split(':')) {
    if (!directory) continue
    const candidate = join(directory, name)
    if (executable(candidate)) return candidate
  }
  return null
}

async function probe(command: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(command, [...args, '--version'], {
      timeout: PROBE_TIMEOUT_MS,
      encoding: 'utf8'
    })
    return parseMpvVersion(stdout || stderr)
  } catch {
    return null
  }
}

/** `--list-options` includes `input-gamepad` only when SDL2 gamepad support is built in. */
async function probeGamepad(command: string, args: string[]): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(command, [...args, '--list-options'], {
      timeout: PROBE_TIMEOUT_MS,
      encoding: 'utf8'
    })
    return /^\s*--input-gamepad\b/m.test(stdout)
  } catch {
    return false
  }
}

async function bundledMpvPath(): Promise<string | null> {
  try {
    // Kept dynamic so the pure arg helpers can be unit-tested without Electron.
    const electron = (await import('electron')) as unknown as {
      app?: { isPackaged: boolean; getAppPath(): string }
    }
    if (!electron.app) return null
    const path = electron.app.isPackaged
      ? join(process.resourcesPath, 'mpv', 'mpv')
      : join(electron.app.getAppPath(), 'resources', 'mpv', 'mpv')
    return executable(path) ? path : null
  } catch {
    return null
  }
}

async function findFlatpak(): Promise<MpvCommand | null> {
  try {
    await execFileAsync('flatpak', ['info', FLATPAK_APP], { timeout: PROBE_TIMEOUT_MS })
  } catch {
    return null
  }
  const prefix = ['run', '--command=mpv', FLATPAK_APP]
  const [version, gamepad] = await Promise.all([
    probe('flatpak', prefix),
    probeGamepad('flatpak', prefix)
  ])
  if (!version) return null
  return {
    kind: 'flatpak',
    path: FLATPAK_APP,
    version,
    displayName: 'mpv (Flatpak)',
    gamepad
  }
}

let cached: Promise<MpvCommand | null> | null = null

/**
 * Linux only. Cached for the app session so status() stays cheap after the
 * first probe. Order: explicit env path, bundled binary, PATH, Flatpak.
 */
export function findMpv(): Promise<MpvCommand | null> {
  cached ??= detectMpv()
  return cached
}

async function detectMpv(): Promise<MpvCommand | null> {
  if (process.platform !== 'linux') return null

  const explicit = process.env['JELLYFIN_MPV_PATH']
  if (explicit && executable(explicit)) {
    const [version, gamepad] = await Promise.all([
      probe(explicit, []),
      probeGamepad(explicit, [])
    ])
    if (version) {
      return { kind: 'native', path: explicit, version, displayName: 'mpv', gamepad }
    }
  }

  const bundled = await bundledMpvPath()
  if (bundled) {
    const [version, gamepad] = await Promise.all([
      probe(bundled, []),
      probeGamepad(bundled, [])
    ])
    if (version) return { kind: 'native', path: bundled, version, displayName: 'mpv', gamepad }
  }

  const onPath = findOnPath('mpv')
  if (onPath) {
    const [version, gamepad] = await Promise.all([
      probe(onPath, []),
      probeGamepad(onPath, [])
    ])
    if (version) return { kind: 'native', path: onPath, version, displayName: 'mpv', gamepad }
  }

  return findFlatpak()
}

/** Test hook; production keeps one result for the whole session. */
export function resetMpvDiscovery(): void {
  cached = null
}

export type MpvPrewarm = 'process' | 'window' | 'none'

export interface MpvArgOptions {
  socketPath: string
  gpuContext: string
  scriptPath?: string | null
  prewarm?: MpvPrewarm
  /** Create the playback window minimized, to be restored after hiding Electron. */
  minimizeWindow?: boolean
  /** Only pass when the discovered mpv was built with SDL2 gamepad support. */
  gamepad?: boolean
}

export function buildMpvArgs(options: MpvArgOptions): string[] {
  const args = [
    '--idle=yes',
    '--fullscreen',
    '--no-border',
    '--no-osc',
    '--no-input-default-bindings',
    ...(options.gamepad ? ['--input-gamepad=yes'] : []),
    `--input-ipc-server=${options.socketPath}`,
    ...(options.scriptPath ? [`--script=${options.scriptPath}`] : []),
    '--vo=gpu-next',
    `--gpu-context=${options.gpuContext}`,
    '--target-colorspace-hint=yes',
    '--hwdec=auto-safe',
    '--video-sync=audio',
    '--keep-open=no',
    '--no-config',
    '--osd-level=0',
    '--sub-pos=88',
    '--msg-level=all=warn'
  ]
  if (options.prewarm === 'window') {
    args.push('--force-window=yes', '--window-minimized=yes')
  } else {
    args.push('--force-window=no')
    if (options.minimizeWindow) args.push('--window-minimized=yes')
  }
  return args
}

export function resolveGpuContext(env: NodeJS.ProcessEnv = process.env): string {
  return env['JELLYFIN_MPV_GPU_CONTEXT'] || (env['DISPLAY'] ? 'x11vk' : 'wayland')
}

export interface SpawnCommand {
  command: string
  args: string[]
}

export function buildSpawn(command: MpvCommand, args: string[]): SpawnCommand {
  if (command.kind === 'flatpak') {
    // The runtime directory is shared with the socket and the copied Lua script.
    return {
      command: 'flatpak',
      args: ['run', '--filesystem=xdg-run/jellyfin-tv', FLATPAK_APP, ...args]
    }
  }
  return { command: command.path, args }
}
