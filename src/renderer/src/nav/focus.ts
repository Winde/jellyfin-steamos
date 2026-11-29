/**
 * Spatial focus navigation for a TV remote, keyboard or gamepad.
 *
 * Derived from the beacon-linux focus engine (MIT, Copyright (c) 2026 Winde).
 * See ACKNOWLEDGEMENTS.md for the full notice.
 *
 * Focus is tracked on the DOM rather than in React state: moving focus is the
 * hottest interaction in a TV app, and a class toggle keeps it at one repaint
 * instead of re-rendering every tile on screen.
 */

export type Direction = 'up' | 'down' | 'left' | 'right'

type Listener = (element: HTMLElement | null) => void

const FOCUSABLE = '[data-focus]:not([data-focus="false"])'
const FOCUS_CLASS = 'is-focused'
const ROW_PIVOT = 48
const ROW_SCROLL_MS = 180

let current: HTMLElement | null = null
let lastContent: HTMLElement | null = null
const listeners = new Set<Listener>()

// Keep the engine in step with real DOM focus (mouse, pointer or a platform
// focus change), not only with the remote's move() calls.
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (event) => {
    const element = event.target as HTMLElement | null
    if (!element?.matches?.(FOCUSABLE) || element === current) return
    if (element.closest('[inert]') || element.matches(':disabled')) return
    // A focus the engine did not start (mouse, platform) wins over a pivot that
    // is still animating, so the page settles where the viewer is looking.
    cancelRowPivot()
    current?.classList.remove(FOCUS_CLASS)
    current?.removeAttribute('data-focused')
    current = element
    element.classList.add(FOCUS_CLASS)
    element.setAttribute('data-focused', 'true')
    if (!element.closest('.rail')) lastContent = element
    for (const listener of listeners) listener(current)
  })
}

export function getFocused(): HTMLElement | null {
  return current
}

export function onFocusChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function isVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect()
  if (rect.width < 1 || rect.height < 1) return false
  const style = getComputedStyle(element)
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0'
}

function candidates(scope?: ParentNode): HTMLElement[] {
  const root = scope ?? document
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      !element.closest('[inert]') && !element.matches(':disabled') && isVisible(element)
  )
}

/** A data attribute names a selector; an invalid one must not break navigation. */
function queryOne(selector: string | undefined): HTMLElement | null {
  if (!selector) return null
  try {
    return document.querySelector<HTMLElement>(selector)
  } catch {
    return null
  }
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

function layoutBox(element: HTMLElement): Box {
  const rect = element.getBoundingClientRect()
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

function scrollInset(style: CSSStyleDeclaration, side: 'Left' | 'Right'): number {
  const explicit = parseFloat(style.getPropertyValue(`scroll-padding-${side.toLowerCase()}`))
  if (Number.isFinite(explicit)) return explicit
  const padding = parseFloat(style.getPropertyValue(`padding-${side.toLowerCase()}`))
  return Number.isFinite(padding) ? padding : 0
}

function revealHorizontally(element: HTMLElement): void {
  const rect = element.getBoundingClientRect()
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    if (!/(auto|scroll)/.test(style.overflowX)) continue
    if (parent.scrollWidth <= parent.clientWidth + 1) continue
    const box = parent.getBoundingClientRect()
    const left = box.left + scrollInset(style, 'Left')
    const right = box.right - scrollInset(style, 'Right')
    if (rect.left < left) {
      parent.scrollLeft = Math.max(0, parent.scrollLeft - (left - rect.left))
    } else if (rect.right > right) {
      parent.scrollLeft = Math.min(
        parent.scrollWidth - parent.clientWidth,
        parent.scrollLeft + (rect.right - right)
      )
    }
  }
}

function verticalScroller(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    if (!/(auto|scroll)/.test(style.overflowY)) continue
    if (parent.scrollHeight <= parent.clientHeight + 1) continue
    return parent
  }
  return null
}

function rowTarget(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>('.row')
}

let pivotFrame: number | null = null
let pivotScroller: HTMLElement | null = null
let pivotSeq = 0

function cancelRowPivot(): void {
  pivotSeq += 1
  if (pivotFrame !== null) cancelAnimationFrame(pivotFrame)
  pivotFrame = null
  pivotScroller = null
}

function scrollToPivot(scroller: HTMLElement, top: number): void {
  cancelRowPivot()
  if (prefersReducedMotion() || Math.abs(top - scroller.scrollTop) < 1) {
    scroller.scrollTop = top
    return
  }
  const seq = ++pivotSeq
  const from = scroller.scrollTop
  const distance = top - from
  const start = performance.now()
  pivotScroller = scroller
  const step = (now: number): void => {
    if (seq !== pivotSeq || pivotScroller !== scroller) return
    const progress = Math.min(1, (now - start) / ROW_SCROLL_MS)
    const eased = 1 - (1 - progress) ** 3
    scroller.scrollTop = from + distance * eased
    if (progress < 1) {
      pivotFrame = requestAnimationFrame(step)
    } else {
      cancelRowPivot()
    }
  }
  pivotFrame = requestAnimationFrame(step)
}

function pivotRow(element: HTMLElement): boolean {
  const target = rowTarget(element)
  if (!target) return false
  const scroller = verticalScroller(target)
  if (!scroller) return false
  revealHorizontally(element)
  const scrollerRect = scroller.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  const rowTop = targetRect.top - scrollerRect.top + scroller.scrollTop
  const max = scroller.scrollHeight - scroller.clientHeight
  const top = Math.max(0, Math.min(max, rowTop - ROW_PIVOT))
  scrollToPivot(scroller, top)
  return true
}

export function setFocused(
  element: HTMLElement | null,
  scroll = true,
  pivotVertical = false
): void {
  current?.classList.remove(FOCUS_CLASS)
  current?.removeAttribute('data-focused')
  current = element
  if (current) {
    current.classList.add(FOCUS_CLASS)
    current.setAttribute('data-focused', 'true')
    current.focus({ preventScroll: true })
    if (!current.closest('.rail')) lastContent = current
    if (scroll) {
      const row = pivotVertical && pivotRow(current)
      if (!row) {
        // A pivot already in flight must not keep scrolling after this reveal,
        // or it lands the page away from the element just focused.
        cancelRowPivot()
        current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    }
  }
  for (const listener of listeners) listener(current)
}

export function focusFirst(prefer?: string, scope?: ParentNode): void {
  const all = candidates(scope)
  const preferred = prefer ? all.find((element) => element.matches(prefer)) : undefined
  setFocused(preferred ?? all[0] ?? null)
}

function pick(from: HTMLElement, pool: HTMLElement[], direction: Direction): HTMLElement | null {
  const a = layoutBox(from)
  const ax = a.left + a.width / 2
  const ay = a.top + a.height / 2
  const horizontal = direction === 'left' || direction === 'right'
  const inRail = Boolean(from.closest('.rail'))

  let best: HTMLElement | null = null
  let bestScore = Infinity

  for (const element of pool) {
    if (element === from) continue
    if (!horizontal && inRail !== Boolean(element.closest('.rail'))) continue
    const b = layoutBox(element)
    const dx = b.left + b.width / 2 - ax
    const dy = b.top + b.height / 2 - ay
    const primary =
      direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy
    if (primary <= 1) continue
    const secondary = horizontal ? Math.abs(dy) : Math.abs(dx)
    const overlap = horizontal
      ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      : Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const thickness = horizontal ? Math.min(a.height, b.height) : Math.min(a.width, b.width)
    const aligned = overlap > thickness * 0.6
    if (horizontal && !aligned) continue
    const score = primary + (aligned ? secondary * 0.2 : secondary * 3)
    if (score < bestScore) {
      bestScore = score
      best = element
    }
  }
  return best
}

function firstOfNextRow(from: HTMLElement, pool: HTMLElement[]): HTMLElement | null {
  if (!from.closest('[data-focus-row]')) return null
  const group = from.closest(
    '.rows, .grid, .keyboard, .tabs, .button-row, .settings__order, .search__results'
  )
  const scoped = group ? pool.filter((element) => group.contains(element)) : pool
  const a = layoutBox(from)
  let nearest: Box | null = null
  const below: { element: HTMLElement; box: Box }[] = []
  for (const element of scoped) {
    if (element === from || !element.closest('[data-focus-row]')) continue
    const box = layoutBox(element)
    if (box.top < a.bottom) continue
    below.push({ element, box })
    if (!nearest || box.top + box.height / 2 < nearest.top + nearest.height / 2) {
      nearest = box
    }
  }
  if (!nearest) return null
  let first: HTMLElement | null = null
  let firstLeft = Infinity
  for (const { element, box } of below) {
    const overlap = Math.min(nearest.bottom, box.bottom) - Math.max(nearest.top, box.top)
    if (overlap <= Math.min(nearest.height, box.height) * 0.6) continue
    if (box.left < firstLeft) {
      firstLeft = box.left
      first = element
    }
  }
  return first
}

function nearestVertical(from: HTMLElement, candidates: HTMLElement[]): HTMLElement | null {
  const a = layoutBox(from)
  const ay = a.top + a.height / 2
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const element of candidates) {
    if (element === from || !isVisible(element)) continue
    const b = layoutBox(element)
    const score = Math.abs(b.top + b.height / 2 - ay)
    if (score < bestScore) {
      bestScore = score
      best = element
    }
  }
  return best
}

function pickVertical(
  from: HTMLElement,
  pool: HTMLElement[],
  direction: Direction
): HTMLElement | null {
  const a = layoutBox(from)
  const inRail = Boolean(from.closest('.rail'))
  const down = direction === 'down'
  const ahead: { element: HTMLElement; box: Box; gap: number }[] = []
  for (const element of pool) {
    if (element === from) continue
    if (inRail !== Boolean(element.closest('.rail'))) continue
    const box = layoutBox(element)
    const gap = down ? box.top - a.bottom : a.top - box.bottom
    if (gap < -1) continue
    ahead.push({ element, box, gap })
  }
  if (!ahead.length) return null
  // Pick the nearest visual band first, then the control closest across it.
  // This keeps Down from jumping over a settings row to a same-column control
  // much further below.
  const minGap = Math.min(...ahead.map((item) => item.gap))
  const band = ahead.filter((item) => item.gap <= minGap + 28)
  const ax = a.left + a.width / 2
  let best: HTMLElement | null = null
  let bestDx = Infinity
  let bestGap = Infinity
  for (const item of band) {
    const dx = Math.abs(item.box.left + item.box.width / 2 - ax)
    if (dx < bestDx || (dx === bestDx && item.gap < bestGap)) {
      best = item.element
      bestDx = dx
      bestGap = item.gap
    }
  }
  return best
}

export function move(direction: Direction, scope?: ParentNode): boolean {
  if (!current || !current.isConnected || !isVisible(current)) {
    focusFirst(undefined, scope)
    return true
  }
  const from = current
  const fromRail = Boolean(from.closest('.rail'))
  const pool = candidates(scope)
  const horizontalPool = fromRail ? pool : pool.filter((element) => !element.closest('.rail'))

  // A master item can name the pane it opens. Right then enters the first
  // control there instead of stopping because no control is vertically aligned.
  if (!scope && !fromRail && direction === 'right') {
    const target = queryOne(from.closest<HTMLElement>('[data-focus-enter]')?.dataset.focusEnter)
    if (target) {
      const first = candidates(target)[0]
      if (first) {
        setFocused(first, true, false)
        return true
      }
    }
  }

  // A detail pane can name the control Left returns to. Only take it when no
  // control inside the pane lies further left, so horizontal rows keep working.
  if (!scope && !fromRail && direction === 'left') {
    const pane = from.closest<HTMLElement>('[data-focus-return]')
    const selector = pane?.dataset.focusReturn
    if (pane && selector) {
      const inPane = pool.filter((element) => pane.contains(element))
      if (!pick(from, inPane, 'left')) {
        const target = queryOne(selector)
        if (target && !target.matches(':disabled') && isVisible(target)) {
          setFocused(target, true, false)
          return true
        }
      }
    }
  }

  const vertical = direction === 'up' || direction === 'down'
  // Panes can keep vertical movement inside themselves; Left/Right cross them.
  const group = from.closest<HTMLElement>('[data-focus-group]')
  const verticalPool = group
    ? pool.filter((element) => element.closest('[data-focus-group]') === group)
    : pool
  // While the scroller still holds a row in this direction, stay in it. Pinned
  // chrome above the scroller must not win on raw viewport distance when the
  // row just above has been scrolled out of sight.
  const scroller = vertical && !fromRail ? verticalScroller(from) : null
  const scrolled = scroller
    ? verticalPool.filter((element) => scroller.contains(element))
    : []
  const inScroller =
    vertical && !scope && scroller ? pickVertical(from, scrolled, direction) : null
  const next = vertical
    ? !scope
      ? inScroller ?? pickVertical(from, verticalPool, direction)
      : pick(from, verticalPool, direction)
    : pick(from, horizontalPool, direction)
  if (next) {
    // Down pivots the row to the top; Up only reveals it, so a row that is
    // already on screen does not jump away from under the viewer.
    setFocused(next, true, !scope && direction === 'down')
    return true
  }
  if (!scope && direction === 'left' && !fromRail && !from.closest('.search__body')) {
    const rail = pool.filter(
      (element) => Boolean(element.closest('.rail')) && !element.closest('.rail__footer')
    )
    const active = document.querySelector<HTMLElement>('.rail .rail__item.is-active')
    if (active && active.getAttribute('title') !== 'Sign out' && pool.includes(active)) {
      setFocused(active, true, false)
      return true
    }
    const nearest = nearestVertical(from, rail)
    if (nearest) {
      setFocused(nearest, true, false)
      return true
    }
  }
  if (!scope && direction === 'left' && from.closest('.search__results')) {
    const keys = pool.filter((element) => Boolean(element.closest('.search__panel')))
    const nearest = nearestVertical(from, keys)
    if (nearest) {
      setFocused(nearest, true, false)
      return true
    }
  }
  if (!scope && direction === 'right' && from.closest('.search__panel')) {
    const results = pool.filter((element) => Boolean(element.closest('.search__results')))
    const nearest = nearestVertical(from, results)
    if (nearest) {
      setFocused(nearest, true, false)
      return true
    }
  }
  if (!scope && direction === 'right' && fromRail) {
    if (lastContent?.isConnected && isVisible(lastContent)) {
      setFocused(lastContent, true, false)
      return true
    }
    const fromBox = layoutBox(from)
    const content = pool.filter(
      (element) => !element.closest('.rail') && layoutBox(element).left > fromBox.left
    )
    const nearest = nearestVertical(from, content)
    if (nearest) {
      setFocused(nearest, true, false)
      return true
    }
  }
  // Right at the end of a row continues on the first item of the next row.
  // It never loops to the beginning of the same row.
  if (direction === 'right') {
    const nextRow = firstOfNextRow(from, horizontalPool)
    if (nextRow) {
      setFocused(nextRow, true, false)
      return true
    }
  }
  return false
}

export function focusWithin(container: HTMLElement): void {
  const first = container.querySelector<HTMLElement>(FOCUSABLE)
  if (first) setFocused(first)
}
