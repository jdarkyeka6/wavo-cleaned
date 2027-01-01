import { useLayoutEffect, useRef } from 'react'
import { Value, reducedMotion } from './engine.js'
import { FEEL, project, soft } from './spring.js'
import { onDrag } from './gesture.js'

/** Move a Value, or put it there if the person asked for less motion. */
function go(value, target, feel, options) {
  if (reducedMotion()) value.set(target)
  else value.to(target, feel, options)
}

/** The highlight behind the active tab. It glides to the next tab, turns around
 * when you change your mind, and can be dragged along the bar. */
export function TabPill({ index, count, onPick }) {
  const ref = useRef(null)
  const pick = useRef(onPick)
  const state = useRef(null)
  useLayoutEffect(() => { pick.current = onPick })

  useLayoutEffect(() => {
    const pill = ref.current
    const bar = pill.parentElement
    const buttons = () => [...bar.querySelectorAll(':scope > button')]
    const x = new Value(0, { onChange: (at) => { pill.style.translate = `${at.toFixed(2)}px 0` } })
    const me = { x, index: 0, dragging: false }
    me.place = () => {
      const button = buttons()[me.index]
      if (!button) return
      pill.style.width = `${button.offsetWidth}px`
      pill.style.height = `${button.offsetHeight}px`
      pill.style.top = `${button.offsetTop}px`
      pill.style.borderRadius = getComputedStyle(button).borderRadius
      if (!me.dragging && !x.moving) x.set(button.offsetLeft)
    }
    me.go = (next, velocity) => {
      me.index = next
      const button = buttons()[next]
      if (button) go(x, button.offsetLeft, velocity ? FEEL.thrown : FEEL.settle, { velocity })
    }
    state.current = me

    let attached = false
    const undrag = onDrag(bar, {
      axis: 'x',
      start: () => {
        me.dragging = true
        attached = false
        x.hold()
      },
      move: (_, finger) => {
        const all = buttons()
        const wide = all[0].offsetWidth
        const at = soft(finger - bar.getBoundingClientRect().left - wide / 2, all[0].offsetLeft, all.at(-1).offsetLeft, 40)
        // First catch up with the finger, then stay exactly under it.
        if (!attached && Math.abs(x.x - at) < 3) attached = true
        if (attached) x.set(at)
        else x.to(at, FEEL.track)
      },
      end: (_, velocity) => {
        me.dragging = false
        const landing = x.x + project(velocity, 0.99)
        const all = buttons()
        let next = 0
        all.forEach((button, i) => {
          if (Math.abs(button.offsetLeft - landing) < Math.abs(all[next].offsetLeft - landing)) next = i
        })
        me.go(next, velocity)
        pick.current(next)
      },
    })
    const resize = new ResizeObserver(() => me.place())
    resize.observe(bar)
    return () => {
      undrag()
      resize.disconnect()
      x.stop()
    }
  }, [count])

  const first = useRef(true)
  useLayoutEffect(() => {
    const me = state.current
    if (first.current) {
      first.current = false
      me.index = index
      me.place()
    } else if (me.index !== index) me.go(index)
  }, [index])

  return <i className="wv-pill" ref={ref} aria-hidden="true" />
}

/** An on/off switch. Tap the row, or drag the knob and change your mind. */
export function ToggleRow({ label, value, onChange }) {
  const row = useRef(null)
  const knob = useRef(null)
  const motion = useRef(null)
  const now = useRef({ value, onChange })
  useLayoutEffect(() => { now.current = { value, onChange } })

  useLayoutEffect(() => {
    const TRAVEL = 18
    const x = new Value(now.current.value ? TRAVEL : 0, {
      precision: 0.1,
      onChange: (at) => { knob.current.style.translate = `${at.toFixed(2)}px 0` },
    })
    x.set(x.x)
    motion.current = { x, TRAVEL }
    let from = 0
    const undrag = onDrag(row.current, {
      axis: 'x',
      begin: (_, event) => Boolean(event.target.closest?.('.toggle')),
      start: () => { from = x.hold() },
      move: (d) => x.set(soft(from + d, 0, TRAVEL, 6)),
      end: (_, velocity) => {
        const on = x.x + project(velocity, 0.99) > TRAVEL / 2
        go(x, on ? TRAVEL : 0, FEEL.thrown, { velocity })
        if (on !== now.current.value) now.current.onChange(on)
      },
    })
    return () => {
      undrag()
      x.stop()
    }
  }, [])

  useLayoutEffect(() => {
    const { x, TRAVEL } = motion.current
    const target = value ? TRAVEL : 0
    if (x.target !== target) go(x, target, FEEL.pop)
  }, [value])

  return <button ref={row} type="button" className="toggle-row" role="switch" aria-checked={Boolean(value)} onClick={() => onChange(!value)}>
    <span>{label}</span><i className={value ? 'toggle on' : 'toggle'}><b ref={knob} /></i>
  </button>
}

/** Keep one style of an element on a spring that follows `target`. */
function useSpring(target, apply, { feel = FEEL.settle, precision = 0.1 } = {}) {
  const ref = useRef(null)
  const motion = useRef(null)
  useLayoutEffect(() => {
    if (motion.current) {
      go(motion.current, target, feel)
      return
    }
    motion.current = new Value(target, { precision, onChange: (x) => { if (ref.current) apply(ref.current.style, x) } })
    motion.current.set(target)
    // Only a new target moves it; the rest never changes for one element.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])
  useLayoutEffect(() => () => {
    motion.current?.stop()
    motion.current = null
  }, [])
  return ref
}

const asWidth = (style, x) => { style.width = `${Math.max(0, x).toFixed(2)}%` }
const asShift = (style, x) => { style.translate = x ? `${x.toFixed(2)}px 0` : '' }
const asTurn = (style, x) => { style.rotate = x ? `${x.toFixed(1)}deg` : '' }

/** A bar that grows and shrinks to its value, and turns around if it changes. */
export function FluidBar({ percent }) {
  return <i ref={useSpring(percent, asWidth, { feel: FEEL.value })} />
}

/** The knob of a switch that is only ever tapped. */
export function Knob({ on, travel }) {
  return <b ref={useSpring(on ? travel : 0, asShift, { feel: FEEL.pop })} />
}

/** An icon that turns, like the plus that becomes a cross. */
export function Spin({ degrees, children }) {
  return <span className="wv-spin" ref={useSpring(degrees, asTurn)}>{children}</span>
}
