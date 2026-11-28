import { describe, expect, it } from 'vitest'
import {
  buildMpvArgs,
  buildSpawn,
  parseMpvVersion,
  resolveGpuContext,
  type MpvCommand
} from './discover'

const socketPath = '/run/user/1000/jellyfin-tv/mpv.sock'
const scriptPath = '/run/user/1000/jellyfin-tv/jellyfin.lua'

describe('mpv arguments', () => {
  it('builds the fullscreen Vulkan configuration without auth', () => {
    const args = buildMpvArgs({
      socketPath,
      gpuContext: 'x11vk',
      scriptPath,
      prewarm: 'process',
      minimizeWindow: true,
      gamepad: true
    })
    expect(args).toContain('--idle=yes')
    expect(args).toContain('--fullscreen')
    expect(args).toContain('--no-osc')
    expect(args).toContain('--input-gamepad=yes')
    expect(args).toContain(`--input-ipc-server=${socketPath}`)
    expect(args).toContain(`--script=${scriptPath}`)
    expect(args).toContain('--no-config')
    expect(args).toContain('--vo=gpu-next')
    expect(args).toContain('--gpu-context=x11vk')
    expect(args).toContain('--target-colorspace-hint=yes')
    expect(args).toContain('--hwdec=auto-safe')
    expect(args).toContain('--force-window=no')
    expect(args).toContain('--window-minimized=yes')
    expect(args.join(' ')).not.toMatch(/authorization|api_key/i)
  })

  it('omits the gamepad flag when the mpv build lacks SDL2 support', () => {
    const args = buildMpvArgs({ socketPath, gpuContext: 'x11vk', gamepad: false })
    expect(args).not.toContain('--input-gamepad=yes')
  })

  it('keeps the window hidden during process prewarm when disabled by env', () => {
    const args = buildMpvArgs({
      socketPath,
      gpuContext: 'wayland',
      prewarm: 'process',
      minimizeWindow: false
    })
    expect(args).toContain('--force-window=no')
    expect(args).not.toContain('--window-minimized=yes')
    expect(args).not.toContain('--force-window=yes')
  })

  it('prewarms a minimized window when requested', () => {
    const args = buildMpvArgs({ socketPath, gpuContext: 'x11vk', prewarm: 'window' })
    expect(args).toContain('--force-window=yes')
    expect(args).toContain('--window-minimized=yes')
  })
})

describe('flatpak spawn', () => {
  it('grants access to the shared runtime directory', () => {
    const command: MpvCommand = {
      kind: 'flatpak',
      path: 'io.mpv.Mpv',
      version: '0.38.0',
      displayName: 'mpv (Flatpak)',
      gamepad: false
    }
    const plan = buildSpawn(command, ['--idle=yes'])
    expect(plan.command).toBe('flatpak')
    expect(plan.args).toEqual([
      'run',
      '--filesystem=xdg-run/jellyfin-tv',
      'io.mpv.Mpv',
      '--idle=yes'
    ])
  })

  it('runs a native binary directly', () => {
    const command: MpvCommand = {
      kind: 'native',
      path: '/usr/bin/mpv',
      version: '0.38.0',
      displayName: 'mpv',
      gamepad: true
    }
    expect(buildSpawn(command, ['--idle=yes'])).toEqual({
      command: '/usr/bin/mpv',
      args: ['--idle=yes']
    })
  })
})

describe('discovery helpers', () => {
  it('parses the mpv version line', () => {
    expect(parseMpvVersion('mpv v0.38.0\nCopyright (C) 2000-2024')).toBe('0.38.0')
    expect(parseMpvVersion('mpv 0.37.0-unknown')).toBe('0.37.0-unknown')
    expect(parseMpvVersion('not mpv')).toBeNull()
  })

  it('prefers X11 Vulkan under X11, Wayland otherwise, and allows an override', () => {
    expect(resolveGpuContext({ DISPLAY: ':0' } as NodeJS.ProcessEnv)).toBe('x11vk')
    expect(resolveGpuContext({} as NodeJS.ProcessEnv)).toBe('wayland')
    expect(
      resolveGpuContext({
        DISPLAY: ':0',
        JELLYFIN_MPV_GPU_CONTEXT: 'waylandvk'
      } as NodeJS.ProcessEnv)
    ).toBe('waylandvk')
  })
})
