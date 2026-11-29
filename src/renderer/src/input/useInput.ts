import { useEffect, useRef } from 'react'
import type { Direction } from '../nav/focus'

export type Action =
  | Direction
  | 'accept'
  | 'back'
  | 'escape'
  | 'menu'
  | 'search'
  | 'playPause'
  | 'prevSection'
  | 'nextSection'
  | 'seekBack'
  | 'seekForward'
  /**
   * The d-pad or stick was let go. Screens ignore it; the player uses it to
   * stop a held scrub at the moment of release instead of waiting for silence.
   */
  | 'seekRelease'

const REPEAT_DELAY = 380
const REPEAT_RATE = 110
const STICK_DEADZONE = 0.55

const BUTTON_ACTIONS: Record<number, Action> = {
  0: 'accept',
  1: 'back',
  3: 'menu',
  4: 'prevSection',
  5: 'nextSection',
  6: 'seekBack',
  7: 'seekForward',
  8: 'back',
  9: 'menu'
}

function isSteamPad(pad: Gamepad): boolean {
  return /vendor:\s*28de/i.test(pad.id) || /steam/i.test(pad.id)
}

function pickPad(pads: (Gamepad | null)[]): Gamepad | null {
  const steam = pads.find((pad) => pad && pad.connected && isSteamPad(pad))
  if (steam) return steam
  return pads.find((pad) => pad && pad.connected) ?? null
}

function readDirection(pad: Gamepad): Direction | null {
  const buttons = pad.buttons
  if (buttons[12]?.pressed) return 'up'
  if (buttons[13]?.pressed) return 'down'
  if (buttons[14]?.pressed) return 'left'
  if (buttons[15]?.pressed) return 'right'
  const x = pad.axes[0] ?? 0
  const y = pad.axes[1] ?? 0
  if (Math.abs(x) > Math.abs(y)) {
    if (x < -STICK_DEADZONE) return 'left'
    if (x > STICK_DEADZONE) return 'right'
  } else {
    if (y < -STICK_DEADZONE) return 'up'
    if (y > STICK_DEADZONE) return 'down'
  }
  return null
}

function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  const tag = element.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || element.isContentEditable
}

function isDirection(action: Action): action is Direction {
  return action === 'up' || action === 'down' || action === 'left' || action === 'right'
}

const KEY_ACTIONS: Record<string, Action> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'accept',
  ' ': 'accept',
  Escape: 'escape',
  Esc: 'escape',
  Backspace: 'escape',
  GoBack: 'escape',
  BrowserBack: 'escape',
  MediaPlayPause: 'playPause',
  MediaStop: 'escape',
  MediaTrackNext: 'nextSection',
  MediaTrackPrevious: 'prevSection',
  ChannelUp: 'prevSection',
  ChannelDown: 'nextSection',
  PageUp: 'prevSection',
  PageDown: 'nextSection',
  '[': 'prevSection',
  ']': 'nextSection',
  m: 'menu',
  '/': 'search'
}

/**
 * One place for every input source. Keyboard, remote and gamepad all emit the
 * same actions, so screens never care which one the viewer is holding.
 *
 * Derived from the beacon-linux input model (MIT, Copyright (c) 2026 Winde).
 * See ACKNOWLEDGEMENTS.md for the full notice.
 */
export function useInput(handler: (action: Action) => void): void {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    let heldKey: string | null = null
    let repeatDelay: number | undefined
    let repeatTimer: number | undefined

    const stopRepeat = (): void => {
      window.clearTimeout(repeatDelay)
      window.clearInterval(repeatTimer)
      repeatDelay = undefined
      repeatTimer = undefined
      heldKey = null
    }

    /** Ends a held direction, so a held scrub stops exactly on release. */
    const release = (): void => {
      if (!heldKey) return
      stopRepeat()
      handlerRef.current('seekRelease')
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTyping(event.target) && event.key !== 'Escape' && event.key !== 'Esc') return
      const action = KEY_ACTIONS[event.key]
      if (!action) return
      event.preventDefault()
      if (event.repeat) return
      handlerRef.current(action)
      if (!isDirection(action)) return
      stopRepeat()
      heldKey = event.key
      repeatDelay = window.setTimeout(() => {
        repeatTimer = window.setInterval(() => handlerRef.current(action), REPEAT_RATE)
      }, REPEAT_DELAY)
    }

    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key === heldKey) release()
    }

    let focused = document.hasFocus()
    const onFocus = (): void => {
      focused = true
    }
    const onBlur = (): void => {
      focused = false
      release()
      stopRepeat()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)

    let frame = 0
    let lastDirection: Direction | null = null
    let nextRepeat = 0
    const buttonState: boolean[] = []

    const loop = (): void => {
      const pads = navigator.getGamepads?.() ?? []
      if (!focused) {
        lastDirection = null
        buttonState.fill(false)
        frame = requestAnimationFrame(loop)
        return
      }
      const pad = pickPad(pads)
      if (pad) {
        const now = performance.now()
        const direction = readDirection(pad)
        if (direction) {
          if (direction !== lastDirection) {
            lastDirection = direction
            nextRepeat = now + REPEAT_DELAY
            handlerRef.current(direction)
          } else if (now >= nextRepeat) {
            nextRepeat = now + REPEAT_RATE
            handlerRef.current(direction)
          }
        } else {
          if (lastDirection) handlerRef.current('seekRelease')
          lastDirection = null
        }
        for (let index = 0; index < pad.buttons.length; index++) {
          const pressed = pad.buttons[index].pressed
          if (pressed && !buttonState[index]) {
            const action = BUTTON_ACTIONS[index]
            if (action) handlerRef.current(action)
          }
          buttonState[index] = pressed
        }
      }
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)

    return () => {
      stopRepeat()
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      cancelAnimationFrame(frame)
    }
  }, [])
}
