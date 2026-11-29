/**
 * One press of a seek key is a fine step. Holding it scrubs: the target keeps
 * moving and speeds up in gears, so a long film is a few seconds away instead
 * of several hundred presses. Both players share these numbers; the mpv Lua
 * mirrors them in resources/mpv/jellyfin.lua.
 */

/** A tap, and the first step of a hold. */
export const SEEK_STEP = 10
/** The shoulder/trigger jump that stays a single coarse step. */
export const SEEK_JUMP = 60
/** A press held this long becomes a scrub instead of another fine step. */
export const HOLD_DELAY = 350
/** No input for this long means the key was released, if no release arrived. */
export const HOLD_GAP = 600
/** How often a held seek moves the target. */
export const HOLD_TICK = 90

/**
 * Scrub speed in seconds of media per second of holding, from the moment the
 * hold begins. The steps are wide enough to feel like gears, not a slope.
 */
const SCRUB_GEARS = [
  { atMs: 0, perSecond: 60 },
  { atMs: 900, perSecond: 180 },
  { atMs: 1900, perSecond: 600 },
  { atMs: 3200, perSecond: 1800 }
] as const

/** Media seconds covered by `elapsedMs` of a held seek. */
export function scrubDistance(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0
  let distance = 0
  for (let index = 0; index < SCRUB_GEARS.length; index += 1) {
    const gear = SCRUB_GEARS[index]
    const next = SCRUB_GEARS[index + 1]
    if (elapsedMs <= gear.atMs) break
    const until = next ? next.atMs : elapsedMs
    distance += ((Math.min(elapsedMs, until) - gear.atMs) / 1000) * gear.perSecond
  }
  return distance
}

export interface SeekBurst {
  dir: -1 | 1
  /** When the press that started this burst arrived. */
  startedAt: number
  /** The last press, repeat or tick. Silence past HOLD_GAP ends the burst. */
  lastAt: number
  /** Position when the burst began; the delta is measured from here. */
  base: number
  target: number
  holding: boolean
  /** Anchor the ramp is measured from, fixed when the hold begins. */
  anchor: number
  holdingSince: number
}

export interface SeekUpdate {
  burst: SeekBurst
  /** Seconds from the position where the burst began. */
  delta: number
  /** True on the update that turns a tap into a hold. */
  holding: boolean
}

function clamp(position: number, duration: number): number {
  const top = duration > 0 ? duration : Number.POSITIVE_INFINITY
  return Math.max(0, Math.min(top, position))
}

function update(burst: SeekBurst, holding = false): SeekUpdate {
  return { burst, delta: burst.target - burst.base, holding }
}

/**
 * A press or a repeat of the key. Repeats only arrive while the key is still
 * down (the input layer reports the release), so a second press in the same
 * direction is a repeat: it adds no step, and after HOLD_DELAY it turns the
 * burst into a held scrub. A press in the other direction, or one arriving
 * after the key has gone quiet, starts a new burst from the current position.
 */
export function pressSeek(options: {
  dir: -1 | 1
  now: number
  position: number
  duration: number
  previous: SeekBurst | null
}): SeekUpdate {
  const { dir, now, position, duration, previous } = options
  if (previous && previous.dir === dir && now - previous.lastAt <= HOLD_GAP) {
    const held = { ...previous, lastAt: now }
    if (held.holding) return update(held)
    if (now - held.startedAt < HOLD_DELAY) return update(held)
    // The hold begins at the position the tap has already reached.
    return update(
      {
        ...held,
        holding: true,
        holdingSince: now,
        anchor: clamp(position, duration),
        target: clamp(position, duration)
      },
      true
    )
  }
  const target = clamp(position + dir * SEEK_STEP, duration)
  return update({
    dir,
    startedAt: now,
    lastAt: now,
    base: position,
    target,
    holding: false,
    anchor: target,
    holdingSince: now
  })
}

/** A tick of the hold loop. `null` means the key has been released. */
export function tickSeek(burst: SeekBurst, now: number, duration: number): SeekUpdate | null {
  if (now - burst.lastAt > HOLD_GAP) return null
  if (!burst.holding) return update(burst)
  const target = clamp(burst.anchor + burst.dir * scrubDistance(now - burst.holdingSince), duration)
  return update({ ...burst, target })
}
