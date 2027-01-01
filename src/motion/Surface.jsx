import { createContext, isValidElement, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PageMotion, SurfaceMotion } from './surface.js'

const PresenceContext = createContext(null)

/**
 * Lets something leave the screen properly. Wrap the condition:
 *   <Presence>{open && <Sheet onClose={…} />}</Presence>
 * The app's state changes at once; only the picture follows. Opening it again
 * while it leaves turns it around instead of starting over.
 */
export function Presence({ children }) {
  const child = isValidElement(children) ? children : null
  const [last, setLast] = useState(child)
  const [hub] = useState(() => new Set())
  if (child && child !== last) setLast(child)
  const exiting = !child && last !== null

  const presence = useMemo(() => ({
    exiting,
    join: (surface) => hub.add(surface),
    left: (surface) => {
      hub.delete(surface)
      if (!hub.size) setLast(null)
    },
    forget: (surface) => hub.delete(surface),
  }), [exiting, hub])

  useEffect(() => {
    // Nothing inside that moves: nothing to wait for.
    if (exiting && !hub.size) presence.left(null)
  }, [exiting, hub, presence])

  return <PresenceContext value={presence}>{child ?? last}</PresenceContext>
}

function useMotion(create, root) {
  const presence = useContext(PresenceContext)
  const motion = useRef(null)
  const exiting = Boolean(presence?.exiting)

  useLayoutEffect(() => {
    const made = create(root.current)
    motion.current = made
    return () => {
      presence?.forget(made)
      made.destroy()
      motion.current = null
    }
    // One motion for as long as the element lives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useLayoutEffect(() => {
    const made = motion.current
    if (!made) return
    if (exiting) made.exit(() => presence.left(made))
    else {
      presence?.join(made)
      made.enter()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exiting])
}

/**
 * The outer element of anything that opens in front of the app.
 *   panel      selector of the part that moves; leave out if it is the whole thing
 *   kind       auto | sheet | dialog | side | pop | toast | cover
 *   onDismiss  closes it; when given, it can also be flicked away
 */
export function Surface({ as: Tag = 'div', panel, kind, origin, onDismiss, ref, children, ...rest }) {
  const root = useRef(null)
  const dismiss = useRef(onDismiss)
  useLayoutEffect(() => { dismiss.current = onDismiss })
  useMotion((el) => new SurfaceMotion(el, { panel, kind, origin, onDismiss: () => dismiss.current }), root)
  const attach = (el) => {
    root.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }
  return <Tag ref={attach} data-press={kind === 'toast' ? 'flat' : undefined} {...rest}>{children}</Tag>
}

/** A chat or Space on top of the list it was opened from. Swipe from the left
 * edge to go back; the list is really there underneath. */
export function DeepPage({ onBack, children }) {
  const root = useRef(null)
  const shade = useRef(null)
  const back = useRef(onBack)
  useLayoutEffect(() => { back.current = onBack })
  useMotion((el) => new PageMotion(el, {
    base: () => document.querySelector('[data-fluid-base]'),
    shade: shade.current,
    onBack: () => back.current,
  }), root)
  return <>
    <i className="wv-shade" ref={shade} aria-hidden="true" />
    <div className="wv-deep" ref={root}>{children}</div>
  </>
}
