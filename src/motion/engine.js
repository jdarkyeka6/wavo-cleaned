// One clock for every moving thing. A Value keeps its position and velocity,
// so a new target, a finger or a reversal always continues from what is on
// screen right now.
import { FEEL, springAt } from './spring.js'

const running = new Set()
let frame = 0
let last = 0

const clock = () => performance.now()
const motionQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null

/** The iPhone setting "Reduce Motion" (or its web equivalent). */
export function reducedMotion() {
  return Boolean(motionQuery?.matches)
}

function tick(now) {
  frame = 0
  // After a hiccup, continue from where things were seen last instead of
  // leaping to where they would have been.
  const gap = last ? now - last : 0
  if (gap > 50) for (const value of running) value.t0 += gap - 17
  last = now
  for (const value of [...running]) value.step(now)
  if (running.size) frame = requestAnimationFrame(tick)
  else last = 0
}

function wake(value) {
  running.add(value)
  if (!frame) frame = requestAnimationFrame(tick)
}

/** For large parts, while they move: the picture is made once and then only
 * shifted. Always set back to '' at rest, or it keeps costing memory. */
export const LAYER = 'transform, translate, scale, opacity'

export class Value {
  /** `precision`: a difference nobody can see. 0.4 for pixels, less for 0..1. */
  constructor(x = 0, { precision = 0.4, onChange } = {}) {
    this.x = x
    this.v = 0
    this.target = x
    this.feel = FEEL.settle
    this.precision = precision
    this.onChange = onChange
    this.done = null
    this.from = x
    this.fromV = 0
    this.t0 = 0
  }

  get moving() {
    return running.has(this)
  }

  /** Exactly here, now: a finger is holding it, or there is nothing to animate. */
  set(x, v = 0) {
    running.delete(this)
    this.done = null
    this.x = x
    this.v = v
    this.target = x
    this.onChange?.(x)
  }

  /** Stay where it is at this moment. Returns that position. */
  hold() {
    if (this.moving) this.sample(clock())
    this.set(this.x)
    return this.x
  }

  /** Go there from here, keeping the current speed unless one is given. */
  to(target, feel = FEEL.settle, { velocity, done } = {}) {
    const now = clock()
    if (this.moving) this.sample(now)
    if (velocity !== undefined) this.v = velocity
    this.from = this.x
    this.fromV = this.v
    this.t0 = now
    this.target = target
    this.feel = feel
    this.done = done || null
    wake(this)
  }

  sample(now) {
    const { x, v } = springAt(this.from, this.fromV, this.target, this.feel, Math.max(0, now - this.t0) / 1000)
    this.x = x
    this.v = v
  }

  step(now) {
    this.sample(now)
    if (Math.abs(this.x - this.target) <= this.precision && Math.abs(this.v) <= this.precision * 25) {
      running.delete(this)
      this.x = this.target
      this.v = 0
      const { done } = this
      this.done = null
      this.onChange?.(this.x)
      done?.()
      return
    }
    this.onChange?.(this.x)
  }

  stop() {
    running.delete(this)
    this.done = null
  }
}
