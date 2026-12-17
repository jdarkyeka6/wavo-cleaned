import test from 'node:test'
import assert from 'node:assert/strict'
import { tabletWeb, webViewport } from '../src/lib/webViewport.js'

const win = (width, height, coarse = true) => ({
  innerWidth: width, innerHeight: height,
  navigator: { userAgent: '', platform: '', maxTouchPoints: coarse ? 5 : 0 },
  matchMedia: () => ({ matches: coarse }),
  visualViewport: { height, scale: 1, offsetTop: 0 }
})
const input = { matches: () => true }

test('rotation and Split View do not open the keyboard even with focus', () => {
  for (const [w, h] of [[768,1024], [1024,768], [834,1194], [1194,834], [600,834]]) {
    const viewport = win(w,h)
    assert.equal(tabletWeb(viewport), w > 760)
    assert.equal(webViewport(viewport,input).keyboard, 0)
  }
})

test('trackpad iPad and mouse desktop at the same width', () => {
  const viewport = win(1024,768,false)
  assert.equal(tabletWeb(viewport), false)
  Object.assign(viewport.navigator, { platform: 'MacIntel', maxTouchPoints: 5 })
  assert.equal(tabletWeb(viewport), true)
})

test('keyboard pan is counted once and requires editing focus', () => {
  const viewport = win(1194,834)
  Object.assign(viewport.visualViewport, { height: 430, offsetTop: 90 })
  assert.deepEqual(webViewport(viewport,input), { height: 430, top: 90, keyboard: 404 })
  assert.equal(webViewport(viewport,null).keyboard, 0)
  viewport.visualViewport.scale = 2
  assert.equal(webViewport(viewport,input).keyboard, 0)
})
