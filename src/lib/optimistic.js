// What a tap changes, shown before the server has answered.
//
// Every change says what the result should be ("my reaction is 🔥"), never
// "flip it", so applying it twice, or on top of fresher data, is harmless.

const replaceIn = (list, id, change) => (list || []).map((item) => (item.id === id ? change(item) : item))
const without = (rows, userId) => (rows || []).filter((row) => row.user_id !== userId)

export function applyChange(data, change, userId) {
  switch (change.type) {
    case 'rsvp':
      return { ...data, plans: replaceIn(data.plans, change.id, (plan) => ({
        ...plan,
        rsvps: [...without(plan.rsvps, userId), { plan_id: plan.id, user_id: userId, response: change.response }],
      })) }
    case 'vote':
      return { ...data, polls: replaceIn(data.polls, change.id, (poll) => {
        const kept = poll.allow_multiple
          ? (poll.votes || []).filter((vote) => vote.user_id !== userId || vote.option_id !== change.option)
          : without(poll.votes, userId)
        return { ...poll, votes: [...kept, { poll_id: poll.id, option_id: change.option, user_id: userId }] }
      }) }
    case 'waveReaction':
      return { ...data, waves: replaceIn(data.waves, change.id, (wave) => ({
        ...wave,
        reactions: [
          ...(wave.reactions || []).filter((row) => row.user_id !== userId || row.emoji !== change.emoji),
          { wave_id: wave.id, user_id: userId, emoji: change.emoji },
        ],
      })) }
    case 'postReaction':
      return { ...data, posts: replaceIn(data.posts, change.id, (post) => ({
        ...post,
        reactions: change.emoji
          ? [...without(post.reactions, userId), { post_id: post.id, user_id: userId, emoji: change.emoji }]
          : without(post.reactions, userId),
      })) }
    case 'postDeleted':
      return { ...data, posts: (data.posts || []).filter((post) => post.id !== change.id) }
    case 'requestAnswered':
      return { ...data, requests: (data.requests || []).filter((request) => request.id !== change.id) }
    case 'privacy':
      return { ...data, privacy: { ...data.privacy, ...change.patch } }
    default:
      return data
  }
}

export function applyChanges(data, changes, userId) {
  return changes.reduce((result, change) => applyChange(result, change, userId), data)
}

/** The reaction a tap should lead to: the same one again takes it away. */
export function nextReaction(post, userId, emoji) {
  const mine = (post?.reactions || []).find((row) => row.user_id === userId)?.emoji
  return mine === emoji ? null : emoji
}

/** Runs jobs with the same key one after another, so fast taps arrive at the
 * server in the order they were made. Different keys do not wait. */
export function createQueue() {
  const tails = new Map()
  let open = 0
  return {
    get busy() { return open > 0 },
    async run(key, job) {
      open += 1
      const turn = (tails.get(key) || Promise.resolve()).then(job)
      const tail = turn.catch(() => {})
      tails.set(key, tail)
      try {
        return await turn
      } finally {
        open -= 1
        if (tails.get(key) === tail) tails.delete(key)
      }
    },
  }
}
