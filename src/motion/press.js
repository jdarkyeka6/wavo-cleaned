// Every button, link and card answers the moment a finger lands on it, and
// acts when the finger comes up. One listener for the whole app, so a new
// button behaves like all others without doing anything.
import { Value, reducedMotion } from './engine.js'
import { FEEL } from './spring.js'
import { onClaim, sequence } from './gesture.js'

const PRESSABLE = 'button, a[href], summary, [role="button"], label.video-wave-change-file, label.video-wave-upload-picker'
/** A finger covers what it presses. Sliding this far off still counts. */
const MARGIN = 24
/** Beyond this, WebKit no longer makes a click out of a touch by itself. */
const NATIVE_TAP = 8

const values = new WeakMap()
let press = null

function depth(el) {
  // Shrink by about the same number of points, whatever the size.
  const size = Math.max(el.offsetWidth, el.offsetHeight, 1)
  return Math.min(0.06, Math.max(0.012, 5 / size))
}

function valueOf(el) {
  let value = values.get(el)
  if (!value) {
    let amount = 0
    value = new Value(0, {
      precision: 0.01,
      onChange: (x) => {
        if (!x) {
          el.style.scale = ''
          el.style.filter = ''
          amount = 0
          return
        }
        if (!amount) amount = depth(el)
        el.style.filter = `brightness(${(1 + 0.3 * Math.max(0, x)).toFixed(3)})`
        if (!reducedMotion() && el.dataset.press !== 'flat') el.style.scale = (1 - amount * x).toFixed(4)
      },
    })
    values.set(el, value)
  }
  return value
}

function light(el, on) {
  const value = valueOf(el)
  if (on) {
    // The glow is there in the very next frame; the size follows as a spring.
    if (value.x < 0.35) value.set(0.35, value.v)
    value.to(1, FEEL.press)
  } else value.to(0, FEEL.release)
}

function usable(el) {
  return el && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[inert]')
}

function down(target, x, y) {
  cancel()
  const el = target instanceof Element ? target.closest(PRESSABLE) : null
  if (!usable(el)) return
  press = { el, x, y, far: 0, rect: el.getBoundingClientRect(), on: true }
  light(el, true)
}

function move(x, y) {
  if (!press) return
  press.far = Math.max(press.far, Math.hypot(x - press.x, y - press.y))
  const { left, right, top, bottom } = press.rect
  const on = x > left - MARGIN && x < right + MARGIN && y > top - MARGIN && y < bottom + MARGIN
  if (on !== press.on) {
    press.on = on
    light(press.el, on)
  }
}

function cancel() {
  if (!press) return
  if (press.on) light(press.el, false)
  press = null
}

export function installPress() {
  if (typeof document === 'undefined' || document.documentElement.dataset.wavoPress) return
  document.documentElement.dataset.wavoPress = '1'
  const quiet = { capture: true, passive: true }

  document.addEventListener('touchstart', (event) => {
    if (event.touches.length > 1) return cancel()
    const t = event.touches[0]
    down(event.target, t.clientX, t.clientY)
  }, quiet)
  document.addEventListener('touchmove', (event) => {
    const t = event.touches[0]
    if (!press || !t) return
    move(t.clientX, t.clientY)
  }, quiet)
  document.addEventListener('touchend', (event) => {
    if (!press) return
    const { el, on, far } = press
    cancel()
    // A plain tap is left to the system. If the finger moved a little, or a
    // drag was being considered, the system drops the tap: do it ourselves.
    if (!on || (far <= NATIVE_TAP && !sequence.held) || !usable(el)) return
    if (event.cancelable) event.preventDefault()
    else if (far <= 2 * NATIVE_TAP) return
    el.click()
  }, { capture: true, passive: false })
  document.addEventListener('touchcancel', cancel, quiet)
  // The list under the finger started scrolling: it was never a tap.
  document.addEventListener('scroll', (event) => {
    if (press?.far > 3 && event.target.contains?.(press.el)) cancel()
  }, quiet)
  onClaim(cancel)

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button === 0) down(event.target, event.clientX, event.clientY)
  }, quiet)
  document.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') move(event.clientX, event.clientY)
  }, quiet)
  document.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'mouse') cancel()
  }, quiet)
  window.addEventListener('blur', cancel)
}
