const SLOP = 8
const MAX_PULL = 48
const EDGE_TOLERANCE = 1

// A nested scroller or a control with its own touch handling owns the gesture.
function canPullPage(target, page, win) {
  for (let el = target; el && el !== page; el = el.parentElement) {
    const { overflowY, overscrollBehaviorY, position, touchAction } = win.getComputedStyle(el)
    if (position === 'fixed' || el.matches('input, select, textarea, [contenteditable]:not([contenteditable="false"])')) return false
    if (touchAction === 'none' || (touchAction?.includes('pan-x') && !touchAction.includes('pan-y'))) return false
    if (/^(auto|scroll)$/.test(overflowY) &&
      (el.scrollHeight > el.clientHeight || /^(contain|none)$/.test(overscrollBehaviorY))) return false
  }
  return true
}

export function installPageOverscroll(win = window) {
  const doc = win.document
  const reducedMotion = () => win.matchMedia('(prefers-reduced-motion: reduce)').matches
  const clear = page => {
    page.classList.remove('edge-pull')
    page.style.removeProperty('--edge-pull')
  }
  let gesture, frame, cancelReturn

  const finish = (animate = true) => {
    if (frame) win.cancelAnimationFrame(frame)
    frame = 0
    if (!gesture) return
    const { page, offset } = gesture
    gesture = null
    if (!offset) return
    if (animate && page.isConnected && !reducedMotion()) {
      const animation = page.animate([{ top: `${offset}px` }, { top: '0px' }], {
        duration: 240, easing: 'cubic-bezier(.22,.75,.26,1)',
      })
      const reset = () => {
        clear(page)
        cancelReturn = null
      }
      animation.onfinish = reset
      cancelReturn = () => {
        animation.cancel()
        reset()
      }
      page.style.removeProperty('--edge-pull')
    } else clear(page)
  }

  const paint = () => {
    frame = 0
    const g = gesture
    if (!g.page.isConnected || doc.body.style.position === 'fixed') { finish(false); return }
    const top = g.scroll.scrollTop
    const max = g.scroll.scrollHeight - g.scroll.clientHeight
    const drag = g.y - g.lastY
    // The WebView owns scrolling and momentum. Only finger travel left over at an edge is elastic.
    const remainder = Math.max(Math.min(0, drag), Math.min(Math.max(0, drag), drag + top - g.top))
    const direction = g.pull || drag
    if (direction > 0 && top <= EDGE_TOLERANCE) g.pull = Math.max(0, g.pull + remainder)
    else if (direction < 0 && top >= max - EDGE_TOLERANCE) g.pull = Math.min(0, g.pull + remainder)
    else g.pull = 0
    g.top = top
    g.lastY = g.y

    const limit = g.pull > 0 ? g.topLimit : MAX_PULL
    const offset = g.pull && limit * g.pull / (2 * limit + Math.abs(g.pull))
    if (offset === g.offset) return
    g.offset = offset
    if (offset) {
      g.page.style.setProperty('--edge-pull', `${offset}px`)
      g.page.classList.add('edge-pull')
    } else clear(g.page)
  }

  const onStart = e => {
    finish(false)
    cancelReturn?.()
    if (e.touches.length !== 1 || e.defaultPrevented || reducedMotion() || doc.body.style.position === 'fixed') return
    const page = e.target.closest?.('#app > .page:not(.under) > .page-in')
    const scroll = doc.scrollingElement
    if (!page || !scroll || !canPullPage(e.target, page, win)) return
    const { clientX: x, clientY: y } = e.touches[0]
    // Moving down at the top must fit inside the app's bottom padding to keep the scroll range stable.
    const padding = parseFloat(win.getComputedStyle(page.closest('#app')).paddingBottom) || 0
    gesture = { page, scroll, x, y, lastY: y, top: scroll.scrollTop, topLimit: Math.min(MAX_PULL, padding), pull: 0, offset: 0, vertical: false }
  }

  const onMove = e => {
    const g = gesture
    if (!g) return
    if (e.defaultPrevented || e.touches.length !== 1) { finish(false); return }
    const { clientX: x, clientY: y } = e.touches[0]
    if (!g.vertical) {
      const dx = Math.abs(x - g.x), dy = Math.abs(y - g.y)
      if (Math.max(dx, dy) < SLOP) return
      if (dx >= dy) { finish(false); return }
      g.vertical = true
    }
    g.y = y
    if (!frame) frame = win.requestAnimationFrame(paint)
  }
  const onEnd = () => finish()
  const listeners = { touchstart: onStart, touchmove: onMove, touchend: onEnd, touchcancel: onEnd }
  for (const [type, listener] of Object.entries(listeners)) win.addEventListener(type, listener, { passive: true })
  return () => {
    for (const [type, listener] of Object.entries(listeners)) win.removeEventListener(type, listener)
    finish(false)
    cancelReturn?.()
  }
}
