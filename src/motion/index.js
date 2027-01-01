// Everything that moves in Wavo goes through here. See docs/MOTION.md.
import './motion.css'
import { installFolds } from './enter.js'
import { installPress } from './press.js'

export { DeepPage, Presence, Surface } from './Surface.jsx'
export { FluidBar, Knob, Spin, TabPill, ToggleRow } from './controls.jsx'
export { useTabMotion } from './useTabMotion.js'
export { PullToRefresh } from './PullToRefresh.jsx'
export { arrive } from './enter.js'
export { revealFluid } from './scroll.js'

export function installMotion() {
  installPress()
  installFolds()
}
