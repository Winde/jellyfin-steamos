import { describe, expect, it } from 'vitest'
import {
  HOLD_GAP,
  pressSeek,
  scrubDistance,
  tickSeek,
  type SeekUpdate
} from './seek'

const duration = 7200

function tap(dir: -1 | 1 = 1, now = 0, position = 600): SeekUpdate {
  return pressSeek({ dir, now, position, duration, previous: null })
}

/**
 * The real shape of a hold: a press, then the input layer's repeats while the
 * key is still down. The first repeat well inside HOLD_DELAY only keeps the
 * burst alive; the next one, once the delay has passed, starts the scrub.
 */
function enterHold(position = 600, dir: -1 | 1 = 1): SeekUpdate {
  const first = pressSeek({ dir, now: 0, position, duration, previous: null })
  const second = pressSeek({
    dir,
    now: 110,
    position: first.burst.target,
    duration,
    previous: first.burst
  })
  return pressSeek({
    dir,
    now: 490,
    position: second.burst.target,
    duration,
    previous: second.burst
  })
}

describe('scrub ramp', () => {
  it('moves immediately and then in widening gears', () => {
    expect(scrubDistance(0)).toBe(0)
    // 60 s/s for the first 900 ms.
    expect(scrubDistance(900)).toBeCloseTo(54, 5)
    // Then 180 s/s: 900-1900 ms adds 180 s.
    expect(scrubDistance(1900)).toBeCloseTo(234, 5)
    // Then 600 s/s: 1900-3200 ms adds 780 s.
    expect(scrubDistance(3200)).toBeCloseTo(1014, 5)
    // Then 1800 s/s.
    expect(scrubDistance(4200)).toBeCloseTo(2814, 5)
    expect(scrubDistance(1000)).toBeCloseTo(72, 5)
    expect(scrubDistance(-100)).toBe(0)
  })

  it('crosses a two hour film in under seven seconds of holding', () => {
    expect(scrubDistance(6500)).toBeLessThan(7200)
    expect(scrubDistance(6800)).toBeGreaterThan(7200)
  })

  it('never runs backwards', () => {
    let previous = 0
    for (let elapsed = 0; elapsed <= 10_000; elapsed += 250) {
      const value = scrubDistance(elapsed)
      expect(value).toBeGreaterThanOrEqual(previous)
      previous = value
    }
  })
})

describe('seek burst', () => {
  it('taps by ten seconds in either direction', () => {
    expect(tap(1).burst.target).toBe(610)
    expect(tap(1).delta).toBe(10)
    expect(tap(-1).burst.target).toBe(590)
    expect(tap(-1).delta).toBe(-10)
  })

  it('clamps to the ends of the film', () => {
    expect(pressSeek({ dir: -1, now: 0, position: 4, duration, previous: null }).burst.target).toBe(0)
    expect(
      pressSeek({ dir: 1, now: 0, position: duration - 4, duration, previous: null }).burst.target
    ).toBe(duration)
  })

  it('keeps a held key from adding taps', () => {
    const first = tap(1, 0)
    const repeat = pressSeek({ dir: 1, now: 110, position: 610, duration, previous: first.burst })
    expect(repeat.holding).toBe(false)
    expect(repeat.delta).toBe(10)
  })

  it('turns into a hold once the press has lasted', () => {
    const entered = enterHold(600)
    expect(entered.holding).toBe(true)
    expect(entered.burst.anchor).toBe(610)
    expect(entered.delta).toBe(10)

    const tick = tickSeek(entered.burst, 490 + 500, duration)
    expect(tick).not.toBeNull()
    // The 10 s step plus 30 s of the first gear.
    expect(tick?.delta).toBeCloseTo(10 + scrubDistance(500), 5)
  })

  it('keeps the ramp anchored to where the hold began', () => {
    const entered = enterHold(900)
    const tick = tickSeek(entered.burst, 490 + 400, duration)
    expect(tick?.burst.target).toBeCloseTo(910 + scrubDistance(400), 5)
  })

  it('starts a new burst when the direction flips', () => {
    const burst = tap(1, 0, 600).burst
    const flipped = pressSeek({ dir: -1, now: 100, position: 610, duration, previous: burst })
    expect(flipped.burst.dir).toBe(-1)
    expect(flipped.delta).toBe(-10)
    expect(flipped.burst.target).toBe(600)
  })

  it('ends after the release gap and treats the next press as a new tap', () => {
    const burst = tap(1).burst
    expect(tickSeek(burst, HOLD_GAP, duration)).not.toBeNull()
    expect(tickSeek(burst, HOLD_GAP + 1, duration)).toBeNull()

    const next = pressSeek({ dir: 1, now: HOLD_GAP + 200, position: 700, duration, previous: burst })
    expect(next.burst.base).toBe(700)
    expect(next.delta).toBe(10)
  })

  it('stops moving once the film ends', () => {
    const entered = enterHold(duration - 5)
    const tick = tickSeek(entered.burst, 490 + 500, duration)
    expect(tick?.burst.target).toBe(duration)
  })
})
