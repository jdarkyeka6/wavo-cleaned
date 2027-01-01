// Dragging with a finger. Decides early and in parallel whether a touch is a
// drag, a scroll or a tap, and hands over position and speed.
import { Tracker } from './spring.js'

/** Movement before a touch counts as a drag, in points. */
export const SLOP = 10

// State of the touch in progress, shared by everything that listens to it.
// The innermost drag that recognises the touch owns it.
export const sequence = { owner: null, held: false }

const claims = new Set()
/** Called when a drag takes over a touch: the control under it is no longer pressed. */
export function onClaim(listener) {
  claims.add(listener)
  return () => claims.delete(listener)
}

if (typeof document !== 'undefined') {
  document.addEventListener('touchstart', (event) => {
    if (event.touches.length === 1) {
      sequence.owner = null
      sequence.held = false
    }
  }, { capture: true, passive: true })
}

/** The scrolling element a touch started in, if it can actually scroll. */
export function scrollerAt(node, root) {
  for (let el = node instanceof Element ? node : node?.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1) {
      const { overflowY } = getComputedStyle(el)
      if (overflowY === 'auto' || overflowY === 'scroll') return el
    }
    if (el === root) break
  }
  return null
}

/**
 * Listen for a drag along one axis.
 *   begin(point, event)  finger down. false: not for us. 'catch': the thing was
 *                        moving and is now held still, so hardly any slop.
 *   can(direction)       may the drag start this way (-1 or 1)?
 *   start(), move(d, at) d: distance since the drag was recognised, at: finger
 *   end(d, velocity)     released, or taken away by the system (velocity 0)
 *   drop()               it was caught, but not dragged: carry on. The tap
 *                        itself still counts, so nobody waits for a movement.
 */
export function onDrag(el, { axis = 'y', begin, can, start, move, end, drop }) {
  const me = {}
  let touch = null

  const point = (event) => {
    const t = event.touches[0] || event.changedTouches[0]
    return axis === 'x' ? [t.clientX, t.clientY] : [t.clientY, t.clientX]
  }

  function claim(main) {
    touch.active = true
    touch.origin = main
    touch.tracker = new Tracker()
    touch.tracker.add(main)
    sequence.owner = me
    claims.forEach((listener) => listener())
    start?.()
  }

  function down(event) {
    if (event.touches.length > 1) {
      finish(0)
      return
    }
    const [main, cross] = point(event)
    const answer = begin ? begin({ main, cross }, event) : true
    if (answer === false || sequence.owner) return
    touch = { main, cross, active: false, caught: answer === 'catch', origin: main, at: main, tracker: null }
  }

  function leave() {
    const { caught } = touch
    touch = null
    if (caught) drop?.()
  }

  function drag(event) {
    if (!touch) return
    const [main, cross] = point(event)
    if (!touch.active) {
      if (sequence.owner) return leave()
      const along = main - touch.main
      const across = Math.abs(cross - touch.cross)
      const far = Math.abs(along)
      if (far < 3 && across < 3) return
      const ours = far > across && (touch.caught || !can || can(Math.sign(along)))
      if (!ours) {
        if (far >= SLOP || across >= SLOP) leave()
        return
      }
      // iOS settles who gets the touch at the first movement. Hold scrolling
      // back from there, or it is too late once the drag is recognised.
      if (!event.cancelable) return leave()
      event.preventDefault()
      sequence.held = true
      if (far < SLOP && !touch.caught) return
      claim(touch.caught ? touch.main : main)
    }
    if (event.cancelable) event.preventDefault()
    touch.at = main
    touch.tracker.add(main)
    move?.(main - touch.origin, main)
  }

  function finish(velocity) {
    if (!touch) return
    if (!touch.active) return leave()
    const ended = touch
    touch = null
    end?.(ended.at - ended.origin, velocity ?? ended.tracker.velocity())
  }
  const up = () => finish()
  const cancel = () => finish(0)

  el.addEventListener('touchstart', down, { passive: true })
  el.addEventListener('touchmove', drag, { passive: false })
  el.addEventListener('touchend', up)
  el.addEventListener('touchcancel', cancel)
  return () => {
    el.removeEventListener('touchstart', down)
    el.removeEventListener('touchmove', drag)
    el.removeEventListener('touchend', up)
    el.removeEventListener('touchcancel', cancel)
  }
}
