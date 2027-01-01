// Movement of anything that comes in front of the app: bottom sheets, dialogs,
// side panels, small menus, notices and full-screen covers.
import { Value, reducedMotion, LAYER } from './engine.js'
import { FEEL, project, rubber, soft, unrubber } from './spring.js'
import { onDrag, scrollerAt } from './gesture.js'

// Places inside a sheet where a finger means something else.
const OWN_DRAG = 'input[type="range"], textarea, select, video, [data-own-drag]'
const clamp01 = (x) => Math.min(1, Math.max(0, x))

function setInert(el, on) {
  if (on) el.setAttribute('inert', '')
  else el.removeAttribute('inert')
}

/** A bottom sheet reaches the bottom of a phone screen; anything else is a dialog. */
function measureKind(panel) {
  const bottom = window.innerHeight - panel.getBoundingClientRect().bottom
  return window.innerWidth <= 760 && bottom < 40 ? 'sheet' : 'dialog'
}

export class SurfaceMotion {
  constructor(root, { panel, kind = 'auto', origin, onDismiss } = {}) {
    this.root = root
    this.panelSelector = panel
    this.wanted = kind
    this.origin = origin
    this.onDismiss = onDismiss
    this.shown = false
    this.leaving = false
    this.scrim = null
    const change = () => this.render()
    this.slide = new Value(0, { onChange: change })
    this.seen = new Value(0, { precision: 0.004, onChange: change })
  }

  get panel() {
    if (!this.panelSelector) return this.root
    return this.root.querySelector(this.panelSelector) || this.root
  }

  /** Which way it leaves: 1 down or right, -1 up. */
  get way() {
    return this.kind === 'toast' && this.top ? -1 : 1
  }

  measure() {
    const { panel } = this
    this.kind = this.wanted === 'auto' ? measureKind(panel) : this.wanted
    const shift = this.slide.x
    const box = panel.getBoundingClientRect()
    if (this.kind === 'side') this.travel = window.innerWidth - box.left + shift + 24
    else if (this.kind === 'toast') {
      this.top = box.top + box.height / 2 - shift < window.innerHeight / 2
      this.travel = 48
    } else this.travel = window.innerHeight - box.top + shift + 24
  }

  /** The dimmed, blurred backdrop becomes a layer of its own, so it can fade
   * with the finger without fading the sheet or recalculating the blur. */
  makeScrim() {
    if (this.scrim || this.panel === this.root) return
    const style = getComputedStyle(this.root)
    const blur = style.backdropFilter || style.webkitBackdropFilter
    const scrim = document.createElement('i')
    scrim.className = 'wv-scrim'
    scrim.setAttribute('aria-hidden', 'true')
    scrim.style.background = style.background
    if (blur && blur !== 'none') {
      scrim.style.setProperty('-webkit-backdrop-filter', blur)
      scrim.style.backdropFilter = blur
    }
    this.root.style.setProperty('background', 'transparent', 'important')
    this.root.style.setProperty('-webkit-backdrop-filter', 'none', 'important')
    this.root.style.setProperty('backdrop-filter', 'none', 'important')
    this.root.prepend(scrim)
    this.scrim = scrim
  }

  enter() {
    this.leaving = false
    setInert(this.root, false)
    if (!this.shown) {
      this.shown = true
      this.makeScrim()
      this.measure()
      const slides = this.kind === 'sheet' || this.kind === 'side' || this.kind === 'toast'
      if (slides && !reducedMotion()) this.slide.set(this.travel * this.way)
      this.listen()
      this.render()
    }
    const toast = this.kind === 'toast'
    this.go(0, toast ? FEEL.toast : FEEL.sheet)
    this.seen.to(1, toast ? FEEL.value : FEEL.pop)
  }

  /** Leave, from wherever it is and at whatever speed it has. */
  exit(done) {
    if (this.leaving) return
    this.leaving = true
    // What is behind it can be used straight away.
    setInert(this.root, true)
    this.release?.()
    let waiting = true
    const finish = () => {
      if (!waiting || !this.leaving) return
      waiting = false
      done()
    }
    if (!this.slide.moving) this.measure()
    const away = this.kind === 'sheet' || this.kind === 'side' || this.kind === 'toast' || this.slide.x * this.way > 1
    if (away && !reducedMotion()) this.go(this.travel * this.way, FEEL.sheet, { done: finish })
    const fades = this.kind !== 'sheet' && this.kind !== 'side'
    this.seen.to(0, FEEL.pop, { done: fades || reducedMotion() ? finish : undefined })
  }

  go(target, feel, options) {
    if (reducedMotion()) {
      this.slide.set(target)
      options?.done?.()
    } else this.slide.to(target, feel, options)
  }

  render() {
    const { panel, kind, root } = this
    if (!kind) return
    const resting = !this.slide.moving && !this.seen.moving && !this.slide.x && this.seen.x === 1 && !this.dragging
    const style = panel.style
    if (resting) {
      style.translate = ''
      style.scale = ''
      style.opacity = ''
      style.transformOrigin = ''
      style.willChange = ''
      if (this.scrim) this.scrim.style.opacity = ''
      return
    }
    const calm = reducedMotion()
    const at = this.slide.x
    const seen = clamp01(this.seen.x)
    const gone = clamp01((at * this.way) / (this.travel || 1))
    style.willChange = LAYER

    if (kind === 'side') style.translate = at ? `${at.toFixed(2)}px 0` : ''
    else if (kind === 'sheet' && at < 0) {
      // Pulled up past its edge: the sheet stretches, still joined to the bottom.
      style.translate = ''
      style.transformOrigin = '50% 100%'
      style.scale = `1 ${(1 - at / Math.max(200, panel.offsetHeight)).toFixed(4)}`
    } else {
      style.translate = at ? `0 ${at.toFixed(2)}px` : ''
      if (kind === 'sheet') style.scale = ''
    }
    if (!calm && (kind === 'dialog' || kind === 'pop' || kind === 'cover')) {
      const small = kind === 'pop' ? 0.9 : 0.95
      style.scale = (small + (1 - small) * this.seen.x).toFixed(4)
      if (this.origin) style.transformOrigin = this.origin
    }
    const solid = (kind === 'sheet' || kind === 'side') && !calm
    style.opacity = solid ? '' : seen.toFixed(3)
    if (this.scrim) this.scrim.style.opacity = (solid ? 1 - gone : seen * (1 - gone)).toFixed(3)
    root.dataset.fluid = kind
  }

  listen() {
    const { kind, root } = this
    if (kind === 'pop' || kind === 'cover') return
    const axis = kind === 'side' ? 'x' : 'y'
    let from = 0
    let scroller = null

    this.release = onDrag(root, {
      axis,
      begin: (_, event) => {
        if (this.leaving) return false
        const { target } = event
        if (!this.panel.contains(target) || target.closest?.(OWN_DRAG)) return false
        scroller = scrollerAt(target, this.panel)
        // Still moving and a finger lands on it: it stops right there.
        if (this.slide.moving && Math.abs(this.slide.x) > 2) {
          this.slide.hold()
          return 'catch'
        }
        return true
      },
      can: (direction) => {
        if (kind === 'side') return direction > 0
        if (kind === 'toast') return true
        // A list inside scrolls first; the sheet only takes over at its top.
        return direction > 0 ? !scroller || scroller.scrollTop <= 0 : !scroller
      },
      start: () => {
        this.dragging = true
        const at = this.slide.hold()
        from = at * this.way < 0 ? unrubber(at, this.room()) : at
      },
      move: (d) => {
        const at = from + d
        const outward = at * this.way
        this.slide.set(outward < 0 ? rubber(at, this.room()) : this.onDismiss() ? at : rubber(at, this.room() * 3))
      },
      drop: () => this.go(0, FEEL.settle),
      end: (_, velocity) => {
        this.dragging = false
        const outward = velocity * this.way
        const landing = this.slide.x * this.way + project(outward)
        const limit = kind === 'toast' ? 24 : this.travel * 0.5
        const dismiss = this.onDismiss()
        if (dismiss && outward > -50 && landing > limit) {
          this.slide.to(this.travel * this.way, FEEL.sheet, { velocity })
          dismiss()
          // Something still being saved may refuse to close: then come back.
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (!this.leaving && !this.dragging) this.go(0, FEEL.settle)
          }))
          return
        }
        if (reducedMotion()) this.slide.set(0)
        else this.slide.to(0, Math.abs(velocity) > 200 ? FEEL.thrown : FEEL.settle, { velocity })
      },
    })
  }

  /** How far it can be stretched the wrong way. */
  room() {
    return this.kind === 'toast' ? 40 : 90
  }

  destroy() {
    this.release?.()
    this.release = null
    this.slide.stop()
    this.seen.stop()
    this.shown = false
  }
}

/** A screen sliding in over the one it came from, like going deeper in iOS. */
export class PageMotion {
  constructor(root, { base, shade, onBack }) {
    this.root = root
    this.base = base
    this.shade = shade
    this.onBack = onBack
    this.leaving = false
    this.x = new Value(0, { onChange: () => this.render() })
  }

  get width() {
    return window.innerWidth
  }

  enter() {
    const fresh = !this.release
    this.leaving = false
    setInert(this.root, false)
    setInert(this.base(), true)
    if (fresh) {
      if (!reducedMotion()) this.x.set(this.width)
      this.listen()
    }
    this.go(0, FEEL.page)
  }

  exit(done) {
    if (this.leaving) return
    this.leaving = true
    setInert(this.root, true)
    setInert(this.base(), false)
    this.render()
    this.go(this.width, this.x.v > 300 ? FEEL.settle : FEEL.page, { done: () => { if (this.leaving) done() } })
  }

  go(target, feel, options) {
    if (reducedMotion()) {
      this.x.set(target)
      options?.done?.()
    } else this.x.to(target, feel, options)
  }

  render() {
    const base = this.base()
    const { x } = this.x
    const covered = !x && !this.x.moving && !this.dragging
    const open = 1 - clamp01(x / this.width)
    this.root.style.translate = x ? `${x.toFixed(2)}px 0` : ''
    this.root.style.willChange = covered ? '' : LAYER
    this.root.toggleAttribute('data-moving', !covered)
    if (this.shade) this.shade.style.willChange = covered ? '' : 'opacity'
    if (this.shade) this.shade.style.opacity = covered ? '' : (open * 0.5).toFixed(3)
    if (!base) return
    // Fully covered, the list behind costs nothing but keeps its place.
    base.style.willChange = covered ? '' : LAYER
    base.style.visibility = covered && !this.leaving ? 'hidden' : ''
    base.style.translate = covered || open === 0 || reducedMotion() ? '' : `${(-0.28 * this.width * open).toFixed(2)}px 0`
  }

  listen() {
    let from = 0
    this.release = onDrag(this.root, {
      axis: 'x',
      begin: ({ main }) => {
        if (this.leaving) return false
        if (this.x.moving && this.x.x > 2) {
          this.x.hold()
          return 'catch'
        }
        return main <= 34
      },
      can: (direction) => direction > 0,
      start: () => {
        this.dragging = true
        from = this.x.hold()
      },
      drop: () => this.go(0, FEEL.page),
      move: (d) => this.x.set(soft(from + d, 0, this.width, 1)),
      end: (_, velocity) => {
        this.dragging = false
        if (velocity > -50 && this.x.x + project(velocity) > this.width * 0.5) {
          this.x.v = velocity
          this.onBack()?.()
          return
        }
        if (reducedMotion()) this.x.set(0)
        else this.x.to(0, FEEL.page, { velocity })
      },
    })
  }

  destroy() {
    this.release?.()
    this.release = null
    this.x.stop()
    const base = this.base()
    if (!base) return
    setInert(base, false)
    base.style.visibility = ''
    base.style.translate = ''
    base.style.willChange = ''
  }
}
