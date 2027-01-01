// Scrolling itself is left to iOS: it already has momentum, edges that give
// and can be caught at any moment. This is only for jumps the app makes.
import { Value, reducedMotion } from './engine.js'
import { FEEL } from './spring.js'

const jumps = new WeakMap()

function scrollParent(el) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return document.scrollingElement
}

/** Bring something into view. A finger on the list stops it immediately. */
export function revealFluid(el, block = 'center') {
  if (!el) return
  const scroller = scrollParent(el)
  const box = el.getBoundingClientRect()
  const frame = scroller.getBoundingClientRect()
  const inset = block === 'center' ? Math.max(0, (scroller.clientHeight - box.height) / 2) : 0
  const limit = scroller.scrollHeight - scroller.clientHeight
  const top = Math.min(limit, Math.max(0, scroller.scrollTop + box.top - frame.top - inset))

  let jump = jumps.get(scroller)
  if (!jump) {
    jump = new Value(scroller.scrollTop, { onChange: (x) => { scroller.scrollTop = x } })
    jumps.set(scroller, jump)
    const stop = () => jump.stop()
    for (const type of ['touchstart', 'wheel', 'pointerdown']) scroller.addEventListener(type, stop, { passive: true })
  }
  if (!jump.moving) jump.set(scroller.scrollTop)
  if (reducedMotion()) jump.set(top)
  else jump.to(top, FEEL.scroll)
}
