// Use the current layout viewport as the reference. A previous portrait
// height is not a keyboard baseline after rotation or Split View resizing.
export function webViewport(win, active) {
  const vv = win.visualViewport
  const height = Math.round(vv?.height || win.innerHeight)
  const editing = active?.isContentEditable ||
    active?.matches?.('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])')
  const overlap = win.innerHeight - height
  const keyboard = editing && overlap > 100 && (vv?.scale ?? 1) === 1 ? overlap : 0
  return { height, keyboard, top: keyboard ? Math.max(0, Math.round(vv?.offsetTop || 0)) : 0 }
}

export function tabletWeb(win) {
  const ipad = /iPad/.test(win.navigator.userAgent) ||
    (win.navigator.platform === 'MacIntel' && win.navigator.maxTouchPoints > 1)
  return win.innerWidth > 760 && (ipad ||
    (win.innerWidth <= 1366 && win.matchMedia('(pointer: coarse)').matches))
}
