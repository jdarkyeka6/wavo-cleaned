import assert from 'node:assert/strict'
import test from 'node:test'
import { applyChange, applyChanges, createQueue, nextReaction } from '../src/lib/optimistic.js'

const me = 'me'
const data = {
  plans: [{ id: 1, rsvps: [{ user_id: 'you', response: 'going' }, { user_id: me, response: 'maybe' }] }, { id: 2, rsvps: [] }],
  polls: [{ id: 1, votes: [{ user_id: me, option_id: 'a' }, { user_id: 'you', option_id: 'a' }] }, { id: 2, allow_multiple: true, votes: [{ user_id: me, option_id: 'a' }] }],
  posts: [{ id: 1, reactions: [{ user_id: me, emoji: '🔥' }, { user_id: 'you', emoji: '🔥' }] }],
  waves: [{ id: 1, reactions: [] }],
  requests: [{ id: 1 }, { id: 2 }],
  privacy: { show_online: true, read_receipts: true },
}
const frozen = JSON.stringify(data)

test('every change shows at once, once, and leaves the original alone', () => {
  const changes = [
    { type: 'rsvp', id: 1, response: 'going' },
    { type: 'vote', id: 1, option: 'b' },
    { type: 'vote', id: 2, option: 'b' },
    { type: 'waveReaction', id: 1, emoji: '⚡' },
    { type: 'postReaction', id: 1, emoji: '👀' },
    { type: 'requestAnswered', id: 1 },
    { type: 'privacy', patch: { show_online: false } },
  ]
  const once = applyChanges(data, changes, me)
  assert.deepEqual(applyChanges(once, changes, me), once, 'applying twice differs')
  assert.equal(JSON.stringify(data), frozen)
  assert.equal(once.plans[0].rsvps.filter((row) => row.response === 'going').length, 2)
  assert.deepEqual(once.polls[0].votes.map((vote) => vote.option_id), ['a', 'b'])
  assert.deepEqual(once.polls[1].votes.map((vote) => vote.option_id), ['a', 'b'])
  assert.deepEqual(once.posts[0].reactions.map((row) => row.emoji), ['🔥', '👀'])
  assert.deepEqual(once.requests, [{ id: 2 }])
  assert.deepEqual(once.privacy, { show_online: false, read_receipts: true })
  assert.deepEqual(applyChange(data, { type: 'postDeleted', id: 1 }, me).posts, [])
})

test('the same reaction again takes it away', () => {
  assert.equal(nextReaction(data.posts[0], me, '🔥'), null)
  assert.equal(nextReaction(data.posts[0], me, '👀'), '👀')
  assert.equal(applyChange(data, { type: 'postReaction', id: 1, emoji: null }, me).posts[0].reactions.length, 1)
})

test('fast taps on one thing are saved in order, other things do not wait', async () => {
  const queue = createQueue()
  const log = []
  const job = (name, ms, fail) => async () => {
    log.push(`start ${name}`)
    await new Promise((done) => setTimeout(done, ms))
    log.push(`end ${name}`)
    if (fail) throw new Error(name)
    return name
  }
  const results = await Promise.allSettled([
    queue.run('poll', job('a', 20, true)),
    queue.run('poll', job('b', 1)),
    queue.run('post', job('c', 1)),
  ])
  assert.deepEqual(results.map((result) => result.status), ['rejected', 'fulfilled', 'fulfilled'])
  assert.ok(log.indexOf('end a') < log.indexOf('start b'))
  assert.ok(log.indexOf('end c') < log.indexOf('end a'))
  assert.equal(queue.busy, false)
})
