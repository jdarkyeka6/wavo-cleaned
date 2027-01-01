// Small arrivals: a new message, the inside of a section you just opened.
import { Value, reducedMotion } from './engine.js'
import { FEEL } from './spring.js'

/** Let an element arrive: from `y` points away, or growing from `scale`. */
export function arrive(el, { y = 0, scale = 1, feel = FEEL.sheet } = {}) {
  if (!el) return
  const calm = reducedMotion()
  const value = new Value(1, {
    precision: 0.01,
    onChange: (x) => {
      el.style.opacity = x ? (1 - Math.min(1, Math.max(0, x))).toFixed(3) : ''
      if (calm) return
      if (y) el.style.translate = x ? `0 ${(y * x).toFixed(2)}px` : ''
      if (scale !== 1) el.style.scale = x ? (1 - (1 - scale) * x).toFixed(4) : ''
    },
  })
  value.set(1)
  value.to(0, feel)
}

const turns = new WeakMap()

function turn(icon, from) {
  let value = turns.get(icon)
  if (!value) {
    value = new Value(0, { precision: 0.3, onChange: (x) => { icon.style.rotate = x ? `${x.toFixed(1)}deg` : '' } })
    turns.set(icon, value)
  }
  value.set((value.moving ? value.hold() : 0) + from)
  value.to(0, FEEL.settle)
}

/** Sections that fold open (<details>): the content arrives from its heading. */
export function installFolds() {
  if (typeof document === 'undefined' || document.documentElement.dataset.wavoFolds) return
  document.documentElement.dataset.wavoFolds = '1'
  let tapped = 0
  document.addEventListener('click', (event) => {
    if (event.target.closest?.('summary')) tapped = performance.now()
  }, true)
  document.addEventListener('toggle', (event) => {
    const fold = event.target
    if (!(fold instanceof HTMLDetailsElement) || performance.now() - tapped > 500) return
    if (!reducedMotion()) {
      for (const icon of fold.querySelectorAll(':scope > summary svg:last-child')) {
        if (getComputedStyle(icon).transform !== 'none' || !fold.open) turn(icon, fold.open ? -45 : 45)
      }
    }
    if (fold.open) for (const part of fold.children) if (part.tagName !== 'SUMMARY') arrive(part, { y: -10, feel: FEEL.pop })
  }, true)
}
