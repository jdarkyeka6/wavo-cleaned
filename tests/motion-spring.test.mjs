import assert from 'node:assert/strict'
import test from 'node:test'
import { FEEL, Tracker, project, rubber, soft, springAt, unrubber } from '../src/motion/spring.js'

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)

test('every feel arrives, and only the thrown ones pass their target', () => {
  for (const [name, feel] of Object.entries(FEEL)) {
    near(springAt(0, 0, 100, feel, feel.response * 3).x, 100, 0.5)
    let top = 0
    for (let t = 0; t < 2; t += 0.004) top = Math.max(top, springAt(0, 0, 100, feel, t).x)
    if (feel.damping === 1) assert.ok(top <= 100.0001, `${name} overshoots`)
    else assert.ok(top > 100 && top < 103, `${name} overshoots by ${top - 100}`)
  }
})

test('a spring starts exactly where and as fast as it was told', () => {
  for (const feel of [FEEL.sheet, FEEL.thrown]) {
    const start = springAt(40, -900, 0, feel, 0)
    assert.deepEqual(start, { x: 40, v: -900 })
    const soon = springAt(40, -900, 0, feel, 1e-5)
    near(soon.x, 40, 0.02)
    near(soon.v, -900, 2)
  }
})

test('turning around halfway has no jump in position or speed', () => {
  for (const feel of [FEEL.page, FEEL.thrown]) {
    const mid = springAt(0, 0, 300, feel, 0.08)
    const on = springAt(mid.x, mid.v, 0, FEEL.page, 1e-5)
    near(on.x, mid.x, 0.05)
    near(on.v, mid.v, 3)
    // It keeps going the old way for a moment: that is the momentum.
    assert.ok(springAt(mid.x, mid.v, 0, FEEL.page, 0.01).x > mid.x)
  }
})

test('splitting a movement into pieces gives the same movement', () => {
  const whole = springAt(0, 500, 200, FEEL.thrown, 0.3)
  let state = { x: 0, v: 500 }
  for (let i = 0; i < 30; i += 1) state = springAt(state.x, state.v, 200, FEEL.thrown, 0.01)
  near(state.x, whole.x, 1e-6)
  near(state.v, whole.v, 1e-4)
})

test('resistance grows, never reverses, and can be undone', () => {
  let last = 0
  let lastStep = Infinity
  for (let pull = 10; pull <= 2000; pull += 10) {
    const shown = rubber(pull, 90)
    assert.ok(shown > last && shown < pull && shown < 90)
    assert.ok(shown - last < lastStep)
    lastStep = shown - last
    last = shown
    near(rubber(-pull, 90), -shown)
    near(unrubber(shown, 90), pull, 0.001)
  }
  assert.equal(soft(50, 0, 100, 40), 50)
  assert.ok(soft(150, 0, 100, 40) > 100 && soft(150, 0, 100, 40) < 140)
})

test('a flick coasts about as far as an iOS list', () => {
  near(project(1000), 499, 1)
  near(project(-1000), -499, 1)
})

test('finger speed comes from the recent path', () => {
  const finger = new Tracker()
  for (let i = 0; i <= 10; i += 1) finger.add(i * 8, i * 16)
  near(finger.velocity(160), 500)
  assert.equal(finger.velocity(300), 0, 'a finger that stopped has no speed')
  for (let i = 1; i <= 10; i += 1) finger.add(80 - i * 8, 160 + i * 16)
  assert.ok(finger.velocity(320) < -400, 'a change of direction counts at once')
  assert.equal(new Tracker().velocity(0), 0)
})
