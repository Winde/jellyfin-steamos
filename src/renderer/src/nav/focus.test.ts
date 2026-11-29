// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { focusFirst, getFocused, move, setFocused } from './focus'

function box(element: HTMLElement, left: number, top: number, width = 100, height = 50): void {
  element.getBoundingClientRect = () =>
    ({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
      x: left,
      y: top,
      toJSON: () => ({})
    }) as DOMRect
}

beforeEach(() => {
  document.body.innerHTML = ''
  window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia
  Element.prototype.scrollIntoView = vi.fn()
  globalThis.requestAnimationFrame = vi.fn(() => 0) as unknown as typeof requestAnimationFrame
  globalThis.cancelAnimationFrame = vi.fn() as unknown as typeof cancelAnimationFrame
})

describe('spatial focus', () => {
  it('moves within a row and Right wraps to the next row’s first item', () => {
    document.body.innerHTML = `
      <div class="rows">
        <div class="row"><div class="row__track" data-focus-row>
          <button id="a" data-focus></button><button id="b" data-focus></button>
        </div></div>
        <div class="row"><div class="row__track" data-focus-row>
          <button id="c" data-focus></button><button id="d" data-focus></button>
        </div></div>
      </div>`
    const a = document.getElementById('a')!
    const b = document.getElementById('b')!
    const c = document.getElementById('c')!
    const d = document.getElementById('d')!
    box(a, 0, 0)
    box(b, 120, 0)
    box(c, 0, 100)
    box(d, 120, 100)

    focusFirst()
    expect(getFocused()).toBe(a)
    move('right')
    expect(getFocused()).toBe(b)
    move('right')
    expect(getFocused()).toBe(c)
    move('right')
    expect(getFocused()).toBe(d)
    move('right')
    expect(getFocused()).toBe(d)
    move('left')
    expect(getFocused()).toBe(c)
  })

  it('does not wrap left from the start of a row', () => {
    document.body.innerHTML = `
      <div class="row"><div class="row__track" data-focus-row>
        <button id="a" data-focus></button><button id="b" data-focus></button>
      </div></div>`
    const a = document.getElementById('a')!
    const b = document.getElementById('b')!
    box(a, 0, 0)
    box(b, 120, 0)
    setFocused(a)
    expect(move('left')).toBe(false)
    expect(getFocused()).toBe(a)
  })

  it('keeps vertical moves inside the rail and Right returns to content', () => {
    document.body.innerHTML = `
      <nav class="rail">
        <button id="r1" data-focus></button><button id="r2" data-focus></button>
      </nav>
      <div class="row"><div class="row__track" data-focus-row>
        <button id="a" data-focus></button>
      </div></div>`
    const r1 = document.getElementById('r1')!
    const r2 = document.getElementById('r2')!
    const a = document.getElementById('a')!
    box(r1, -120, 0)
    box(r2, -120, 60)
    box(a, 0, 0)
    setFocused(r1)
    move('down')
    expect(getFocused()).toBe(r2)
    move('up')
    expect(getFocused()).toBe(r1)
    move('right')
    expect(getFocused()).toBe(a)
  })

  it('moves down to the nearest row even when the next control is far across it', () => {
    document.body.innerHTML = `
      <button id="reset" data-focus></button>
      <div class="settings__order">
        <div class="settings-row"><div class="settings-row__actions" data-focus-row>
          <button id="up" data-focus></button><button id="down" data-focus></button>
        </div></div>
      </div>
      <button id="libraries" data-focus></button>`
    const reset = document.getElementById('reset')!
    const up = document.getElementById('up')!
    const down = document.getElementById('down')!
    const libraries = document.getElementById('libraries')!
    box(reset, 128, 100, 200, 40)
    box(up, 770, 160, 64, 40)
    box(down, 900, 160, 64, 40)
    box(libraries, 128, 500, 200, 40)
    setFocused(reset)
    expect(move('down')).toBe(true)
    expect(getFocused()).toBe(up)
    move('right')
    expect(getFocused()).toBe(down)
  })

  it('opens the main rail from the first content row and skips Sign out', () => {
    document.body.innerHTML = `
      <nav class="rail">
        <button id="home" data-focus></button>
        <div class="rail__footer"><button id="signout" data-focus></button></div>
      </nav>
      <div class="route"><div class="screen__scroll"><div class="row"><div class="row__track" data-focus-row>
        <button id="low" data-focus></button>
      </div></div></div></div>`
    const home = document.getElementById('home')!
    const signout = document.getElementById('signout')!
    const low = document.getElementById('low')!
    box(home, -60, 20)
    box(signout, -60, 720)
    box(low, 200, 660)
    setFocused(low)
    expect(move('left')).toBe(true)
    expect(getFocused()).toBe(home)
    expect(getFocused()).not.toBe(signout)
  })

  it('opens the rail from the left edge of a lower carousel too', () => {
    document.body.innerHTML = `
      <nav class="rail"><button id="home" data-focus></button></nav>
      <div class="route"><div class="screen__scroll">
        <div class="row"><div class="row__track" data-focus-row><button id="top" data-focus></button></div></div>
        <div class="row"><div class="row__track" data-focus-row><button id="low" data-focus></button></div></div>
      </div></div>`
    const home = document.getElementById('home')!
    const top = document.getElementById('top')!
    const low = document.getElementById('low')!
    box(home, -60, 20)
    box(top, 200, 100)
    box(low, 200, 660)
    setFocused(low)
    expect(move('left')).toBe(true)
    expect(getFocused()).toBe(home)
  })

  it('enters a detail pane from a master item and returns to the selected item', () => {
    document.body.innerHTML = `
      <nav class="rail"><button id="rail" data-focus></button></nav>
      <div class="settings-layout">
        <nav class="settings-master" data-focus-group="settings-master">
          <button id="master" class="settings-master__item" data-focus data-active="true"
            data-focus-enter="[data-settings-detail]"></button>
        </nav>
        <div id="detail" data-settings-detail data-focus-group="settings-detail"
          data-focus-return=".settings-master__item[data-active='true']">
          <div class="tabs" data-focus-row>
            <button id="one" data-focus></button><button id="two" data-focus></button>
          </div>
          <button id="below" data-focus></button>
        </div>
      </div>`
    const rail = document.getElementById('rail')!
    const master = document.getElementById('master')!
    const one = document.getElementById('one')!
    const two = document.getElementById('two')!
    const below = document.getElementById('below')!
    box(rail, -60, 20)
    box(master, 0, 100, 200, 60)
    box(one, 300, 100, 80, 60)
    box(two, 420, 100, 80, 60)
    box(below, 300, 300, 200, 60)

    setFocused(master)
    expect(move('down')).toBe(false)
    expect(getFocused()).toBe(master)
    expect(move('right')).toBe(true)
    expect(getFocused()).toBe(one)

    expect(move('up')).toBe(false)
    expect(getFocused()).toBe(one)

    setFocused(two)
    expect(move('left')).toBe(true)
    expect(getFocused()).toBe(one)

    setFocused(one)
    expect(move('left')).toBe(true)
    expect(getFocused()).toBe(master)

    setFocused(below)
    expect(move('left')).toBe(true)
    expect(getFocused()).toBe(master)

    // From the master itself, Left still opens the app rail.
    expect(move('left')).toBe(true)
    expect(getFocused()).toBe(rail)
  })

  it('ignores disabled and invisible controls', () => {
    document.body.innerHTML = `
      <button id="off" data-focus disabled></button>
      <button id="hidden" data-focus></button>
      <button id="on" data-focus></button>`
    const hidden = document.getElementById('hidden')!
    hidden.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    box(document.getElementById('on')!, 10, 10)
    focusFirst()
    expect(getFocused()).toBe(document.getElementById('on'))
  })

  it('keeps Up in the scroller even when pinned chrome is nearer', () => {
    document.body.innerHTML = `
      <button id="header" data-focus></button>
      <div class="screen__scroll" id="scroll">
        <div class="grid" data-focus-row>
          <button id="top" data-focus></button>
          <button id="low" data-focus></button>
        </div>
      </div>`
    const scroll = document.getElementById('scroll')!
    const header = document.getElementById('header')!
    const top = document.getElementById('top')!
    const low = document.getElementById('low')!
    scroll.style.overflowY = 'auto'
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 400 })
    box(scroll, 0, 60, 800, 400)
    box(header, 0, 0, 200, 40)
    // The row above has been scrolled out, so on screen the pinned header is
    // closer to `low` than `top` is. Up still belongs to the row above.
    box(top, 100, -200, 100, 50)
    box(low, 100, 100, 100, 50)

    setFocused(low)
    expect(move('up')).toBe(true)
    expect(getFocused()).toBe(top)
  })

  it('only pivots the row Down, and reveals it Up', () => {
    document.body.innerHTML = `
      <div class="screen__scroll" id="scroll">
        <div class="rows">
          <div class="row" id="one"><div class="row__track" data-focus-row>
            <button id="a" data-focus></button>
          </div></div>
          <div class="row" id="two"><div class="row__track" data-focus-row>
            <button id="b" data-focus></button>
          </div></div>
        </div>
      </div>`
    const scroll = document.getElementById('scroll')!
    const one = document.getElementById('one')!
    const two = document.getElementById('two')!
    const a = document.getElementById('a')!
    const b = document.getElementById('b')!
    scroll.style.overflowY = 'auto'
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 400 })
    box(scroll, 0, 60, 800, 400)
    box(one, 0, 100, 800, 160)
    box(a, 100, 120, 200, 60)
    box(two, 0, 350, 800, 160)
    box(b, 100, 370, 200, 60)

    setFocused(a)
    expect(move('down')).toBe(true)
    expect(getFocused()).toBe(b)
    // Down pins the row it lands on just below the top edge.
    expect(scroll.scrollTop).toBe(242)

    setFocused(b)
    ;(Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>).mockClear()
    expect(move('up')).toBe(true)
    expect(getFocused()).toBe(a)
    // Up leaves a row it can already show in place instead of pinning it top.
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('cancels a pivot still in flight when a later move reveals a tile', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia
    let queued: FrameRequestCallback | null = null
    globalThis.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      queued = callback
      return 77
    }) as unknown as typeof requestAnimationFrame
    globalThis.cancelAnimationFrame = vi.fn() as unknown as typeof cancelAnimationFrame

    document.body.innerHTML = `
      <div class="screen__scroll" id="scroll">
        <div class="row" id="row"><div class="row__track" data-focus-row>
          <button id="a" data-focus></button>
        </div></div>
      </div>
      <button id="b" data-focus></button>`
    const scroll = document.getElementById('scroll')!
    const row = document.getElementById('row')!
    const a = document.getElementById('a')!
    const b = document.getElementById('b')!
    scroll.style.overflowY = 'auto'
    Object.defineProperty(scroll, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(scroll, 'clientHeight', { configurable: true, value: 400 })
    box(scroll, 0, 60, 800, 400)
    box(row, 0, 300, 800, 160)
    box(a, 100, 320, 200, 60)
    box(b, 100, 500, 200, 60)

    setFocused(a, true, true)
    expect(globalThis.requestAnimationFrame).toHaveBeenCalled()
    expect(queued).not.toBeNull()

    setFocused(b, true, false)
    expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(77)
  })
})
