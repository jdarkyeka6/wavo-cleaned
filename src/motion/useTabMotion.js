import { useLayoutEffect, useRef } from 'react'
import { LAYER, Value, reducedMotion } from './engine.js'
import { FEEL } from './spring.js'

/** The screen of a newly chosen tab comes in from the side its tab is on. */
export function useTabMotion(container, index, still) {
  const previous = useRef(index)
  const motion = useRef(null)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = index
    if (from === index || still || reducedMotion()) return
    const screen = container.current?.firstElementChild
    if (!screen) return
    const carried = motion.current?.moving ? motion.current.hold() : 0
    const side = Math.sign(index - from)
    const value = new Value(0, {
      onChange: (x) => {
        screen.style.willChange = x ? LAYER : ''
        screen.style.translate = x ? `${x.toFixed(2)}px 0` : ''
        screen.style.opacity = x ? Math.max(0, 1 - Math.abs(x) / 64).toFixed(3) : ''
      },
    })
    motion.current = value
    value.set(Math.max(-48, Math.min(48, carried / 2 + side * 32)))
    value.to(0, FEEL.swap)
  }, [container, index, still])
}
