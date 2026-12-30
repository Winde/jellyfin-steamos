import { describe, expect, it } from 'vitest'
import { dropSteamInputModule } from './steam-input'

describe('Steam input module', () => {
  it("drops Steam's module so Game Mode keys are not typed twice", () => {
    const env = { GTK_IM_MODULE: 'Steam', GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' }
    expect(dropSteamInputModule(env, 'linux')).toBe(true)
    expect(env).toEqual({ GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' })
  })

  it('handles case and surrounding whitespace', () => {
    const env = { GTK_IM_MODULE: ' steam ' }
    expect(dropSteamInputModule(env, 'linux')).toBe(true)
    expect(env.GTK_IM_MODULE).toBeUndefined()
  })

  it('leaves other input modules and platforms alone', () => {
    const ibus = { GTK_IM_MODULE: 'ibus' }
    expect(dropSteamInputModule(ibus, 'linux')).toBe(false)
    expect(ibus.GTK_IM_MODULE).toBe('ibus')
    const windows = { GTK_IM_MODULE: 'Steam' }
    expect(dropSteamInputModule(windows, 'win32')).toBe(false)
    expect(windows.GTK_IM_MODULE).toBe('Steam')
    expect(dropSteamInputModule({}, 'linux')).toBe(false)
  })
})
