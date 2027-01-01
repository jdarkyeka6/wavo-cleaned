// The physics behind every movement in Wavo. Pure maths: no page, no timers.
//
// A spring has no duration. It has a position, a velocity and a place it is
// being pulled towards, so it can be redirected at any moment and simply carry
// on. `response` is roughly how long it takes to get there (seconds), `damping`
// is how much it overshoots: 1 not at all, lower is livelier.
//
// Overshoot is only for movements that were thrown by a finger. Things that
// appear because of a tap use damping 1.

export const FEEL = Object.freeze({
  press: { damping: 1, response: 0.1 }, // finger goes down on a control
  release: { damping: 1, response: 0.26 }, // finger comes off it
  track: { damping: 1, response: 0.12 }, // catching up with a finger
  pop: { damping: 1, response: 0.24 }, // small menus and dialogs
  sheet: { damping: 1, response: 0.32 }, // bottom sheets and side panels
  page: { damping: 1, response: 0.34 }, // a chat or Space sliding over its list
  swap: { damping: 1, response: 0.26 }, // switching tabs
  settle: { damping: 1, response: 0.3 }, // back from past an edge
  value: { damping: 1, response: 0.4 }, // bars and other readouts
  scroll: { damping: 1, response: 0.5 }, // jumping to a message
  thrown: { damping: 0.82, response: 0.36 }, // let go while moving
  toast: { damping: 0.86, response: 0.36 }, // notices
})

/** Where a spring is, and how fast, `t` seconds after it was at x0 moving at v0. */
export function springAt(x0, v0, target, { damping, response }, t) {
  if (t <= 0) return { x: x0, v: v0 }
  const w = (2 * Math.PI) / response
  const d = x0 - target
  if (damping >= 1) {
    const b = v0 + w * d
    const e = Math.exp(-w * t)
    return { x: target + (d + b * t) * e, v: (b - w * (d + b * t)) * e }
  }
  const wd = w * Math.sqrt(1 - damping * damping)
  const k = damping * w
  const b = (v0 + k * d) / wd
  const e = Math.exp(-k * t)
  const cos = Math.cos(wd * t)
  const sin = Math.sin(wd * t)
  return {
    x: target + e * (d * cos + b * sin),
    v: e * ((b * wd - k * d) * cos - (d * wd + k * b) * sin),
  }
}

/** How much further something would coast, released at v (per second). Same
 * friction as an iOS list, so a flick goes as far as people expect. */
export function project(v, rate = 0.998) {
  return ((v / 1000) * rate) / (1 - rate)
}

/** Resistance past an edge: the further you pull, the less it gives. */
export function rubber(over, size, give = 0.55) {
  if (!over || size <= 0) return 0
  return Math.sign(over) * (1 - 1 / ((Math.abs(over) * give) / size + 1)) * size
}

/** The pull that would have produced this stretch. Needed when a finger
 * catches something that is still past its edge, so it does not jump. */
export function unrubber(shown, size, give = 0.55) {
  const part = Math.min(0.999, Math.abs(shown) / size)
  return Math.sign(shown) * ((size * (1 / (1 - part) - 1)) / give)
}

/** x inside [low, high], with resistance outside it. */
export function soft(x, low, high, size, give) {
  if (x < low) return low + rubber(x - low, size, give)
  if (x > high) return high + rubber(x - high, size, give)
  return x
}

/** Finger speed from its recent path, not from the last two samples, which
 * are too jumpy. A finger that stopped before letting go has no speed. */
export class Tracker {
  constructor(now = () => performance.now()) {
    this.now = now
    this.points = []
  }

  add(x, t = this.now()) {
    this.points.push([t, x])
    while (this.points.length > 2 && t - this.points[0][0] > 100) this.points.shift()
  }

  velocity(t = this.now()) {
    const { points } = this
    if (points.length < 2) return 0
    const [t1, x1] = points[points.length - 1]
    const [t0, x0] = points[0]
    if (t - t1 > 70 || t1 - t0 < 1) return 0
    return ((x1 - x0) / (t1 - t0)) * 1000
  }
}
