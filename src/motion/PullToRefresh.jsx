import { useLayoutEffect, useRef, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { LAYER, Value, reducedMotion } from './engine.js'
import { FEEL, rubber, unrubber } from './spring.js'
import { onDrag, scrollerAt } from './gesture.js'

const REACH = 190 // the furthest it can ever be stretched
const TRIGGER = 66 // let go beyond this and it refreshes
const REST = 50 // where it waits while refreshing

/** Pull a list down past its top. It follows the finger with growing
 * resistance, and can be grabbed again or scrolled while it refreshes. */
export function PullToRefresh({ onRefresh, children }) {
  const shell = useRef(null)
  const refresh = useRef(onRefresh)
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => { refresh.current = onRefresh })

  useLayoutEffect(() => {
    const root = shell.current
    const pill = root.querySelector(':scope > .pull-indicator')
    const content = root.querySelector(':scope > .app-content')
    let working = false
    let alive = true
    let from = 0
    const pull = new Value(0, {
      onChange: (x) => {
        content.style.willChange = x ? LAYER : ''
        content.style.translate = x ? `0 ${x.toFixed(2)}px` : ''
        pill.style.opacity = Math.min(1, Math.max(0, x / TRIGGER)).toFixed(3)
        pill.style.transform = `translateY(${(Math.min(x, TRIGGER + 20) - 44).toFixed(2)}px)`
        pill.firstElementChild.style.rotate = working ? '' : `${Math.round(x * 3)}deg`
        pill.toggleAttribute('data-ready', x >= TRIGGER && !working)
      },
    })
    pull.set(0)
    const rest = (target, velocity) => {
      if (reducedMotion()) pull.set(target)
      else pull.to(target, FEEL.settle, { velocity })
    }

    const undrag = onDrag(root, {
      begin: (_, event) => {
        if (event.target.closest?.('input, textarea, select, .bottom-nav')) return false
        for (let el = scrollerAt(event.target, root); el; el = scrollerAt(el.parentElement, root)) {
          if (el.scrollTop > 0) return false
          if (el === root || !root.contains(el.parentElement)) break
        }
        if (pull.moving && pull.x > 4) {
          pull.hold()
          return 'catch'
        }
        return true
      },
      can: (direction) => direction > 0,
      start: () => { from = unrubber(pull.hold(), REACH) },
      move: (d) => pull.set(Math.max(0, rubber(from + d, REACH))),
      drop: () => rest(working ? REST : 0),
      end: async (_, velocity) => {
        if (pull.x < TRIGGER || working) {
          rest(working ? REST : 0, velocity)
          return
        }
        working = true
        setBusy(true)
        rest(REST, velocity)
        try {
          await refresh.current()
        } finally {
          working = false
          if (alive) {
            setBusy(false)
            rest(0)
          }
        }
      },
    })
    return () => {
      alive = false
      undrag()
      pull.stop()
    }
  }, [])

  return <div className="pull-shell" ref={shell}>
    <div className={busy ? 'pull-indicator refreshing' : 'pull-indicator'} role="status"><RotateCw size={16} /> {busy ? 'Refreshing' : 'Refresh'}</div>
    {children}
  </div>
}
