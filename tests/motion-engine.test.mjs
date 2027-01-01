import assert from 'node:assert/strict'
import test from 'node:test'

// A pretend screen: frames happen when the test says so.
let time = 0
let frames = []
let calm = false
globalThis.performance = { now: () => time }
globalThis.requestAnimationFrame = (fn) => frames.push(fn)
globalThis.window = { matchMedia: () => ({ get matches() { return calm } }) }
const frame = (ms = 16) => {
  time += ms
  const due = frames
  frames = []
  due.forEach((fn) => fn(time))
}
const { Value, reducedMotion } = await import('../src/motion/engine.js')
const { FEEL } = await import('../src/motion/spring.js')

test('moves, arrives exactly, says so once, and then costs nothing', () => {
  let done = 0
  const value = new Value(0)
  value.to(300, FEEL.page, { done: () => { done += 1 } })
  for (let i = 0; i < 120; i += 1) frame()
  assert.equal(value.x, 300)
  assert.equal(value.moving, false)
  assert.equal(done, 1)
  assert.equal(frames.length, 0, 'the clock is still running')
})

test('tapping open and closed very fast never jumps', () => {
  const value = new Value(0)
  let last = 0
  for (let i = 0; i < 60; i += 1) {
    value.to(i % 2 ? 0 : 400, FEEL.sheet)
    for (let k = 0; k < 1 + (i % 3); k += 1) {
      frame()
      assert.ok(Math.abs(value.x - last) < 110, `jumped ${value.x - last}`)
      last = value.x
    }
  }
  value.to(0, FEEL.sheet)
  for (let i = 0; i < 120; i += 1) frame()
  assert.equal(value.x, 0)
})

test('a finger catches it exactly where it is', () => {
  const value = new Value(0)
  value.to(400, FEEL.page)
  for (let i = 0; i < 6; i += 1) frame()
  const seen = value.x
  assert.ok(seen > 20 && seen < 380)
  value.hold()
  assert.ok(Math.abs(value.x - seen) < 0.001)
  frame()
  assert.ok(Math.abs(value.x - seen) < 0.001, 'it kept moving under the finger')
  value.to(0, FEEL.page, { velocity: 800 })
  frame()
  assert.ok(value.x > seen, 'the throw was ignored')
})

test('an interrupted movement does not report that it arrived', () => {
  let done = 0
  const value = new Value(0)
  value.to(100, FEEL.pop, { done: () => { done += 1 } })
  frame()
  value.to(0, FEEL.pop)
  for (let i = 0; i < 120; i += 1) frame()
  assert.equal(done, 0)
})

test('after a hiccup it continues instead of leaping', () => {
  const value = new Value(0)
  value.to(400, FEEL.page)
  for (let i = 0; i < 4; i += 1) frame()
  const before = value.x
  frame(500)
  assert.ok(value.x - before < 90, `leapt ${value.x - before}`)
  assert.ok(value.x > before)
})

test('the setting for less motion is read live', () => {
  assert.equal(reducedMotion(), false)
  calm = true
  assert.equal(reducedMotion(), true)
  calm = false
})
