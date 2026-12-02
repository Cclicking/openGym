// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installPageOverscroll } from './page-overscroll.js'

let page, target, scroll, stop, frame, animation

function touch(type, x, y, from = target) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] })
  from.dispatchEvent(event)
  return event
}

const offset = () => parseFloat(page.style.getPropertyValue('--edge-pull')) || 0
const move = (x, y, from) => {
  const event = touch('touchmove', x, y, from)
  frame?.()
  frame = null
  expect(event.defaultPrevented).toBe(false)
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app" style="padding-bottom:80px"><div class="page"><div class="page-in"><button>A</button></div></div></div>'
  page = document.querySelector('.page-in')
  target = page.querySelector('button')
  scroll = { scrollTop: 0, scrollHeight: 1400, clientHeight: 600 }
  vi.spyOn(document, 'scrollingElement', 'get').mockReturnValue(scroll)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frame = cb; return 1 })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => { frame = null })
  animation = { cancel: vi.fn() }
  page.animate = vi.fn(() => animation)
  stop = installPageOverscroll(window)
})

afterEach(() => {
  stop()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('Android page edge pull', () => {
  it('resists a top-edge drag and returns to rest on release', () => {
    touch('touchstart', 100, 200)
    move(100, 300)
    expect(offset()).toBeGreaterThan(0)
    expect(offset()).toBeLessThan(48)
    touch('touchend')
    expect(page.animate).toHaveBeenCalledWith([{ top: expect.stringMatching(/px$/) }, { top: '0px' }], expect.anything())
    animation.onfinish()
    expect(page.classList.contains('edge-pull')).toBe(false)
  })

  it('uses only the unconsumed drag at the bottom and clears on reversal into the page', () => {
    scroll.scrollTop = 690
    touch('touchstart', 100, 380)
    scroll.scrollTop = 760
    move(100, 310)
    expect(offset()).toBe(0)
    scroll.scrollTop = 800
    move(100, 250)
    expect(offset()).toBeCloseTo(-48 * 20 / 116)
    scroll.scrollTop = 760
    move(100, 290)
    expect(offset()).toBe(0)
  })

  it('leaves horizontal gestures and nested scroll areas alone', () => {
    touch('touchstart', 100, 200)
    move(200, 215)
    move(200, 310)
    expect(offset()).toBe(0)
    const nested = document.createElement('div')
    nested.style.overflowY = 'auto'
    Object.defineProperties(nested, { scrollHeight: { value: 100 }, clientHeight: { value: 50 } })
    nested.appendChild(target)
    page.appendChild(nested)
    touch('touchstart', 100, 200)
    move(100, 300)
    expect(offset()).toBe(0)
  })

  it('skips the edge effect when reduced motion is requested', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true })
    touch('touchstart', 100, 200)
    move(100, 300)
    expect(offset()).toBe(0)
  })
})
