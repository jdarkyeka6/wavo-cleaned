import test from 'node:test'
import assert from 'node:assert/strict'
import { trustedMediaUrl } from './trustedMedia.js'

test('allows Wavo storage, Giphy images and legacy Drive files', () => {
  assert.ok(trustedMediaUrl('https://vwgfohrtgharvqcndruw.supabase.co/storage/v1/object/public/chat-files/a/b.png', 'image'))
  assert.ok(trustedMediaUrl('https://media3.giphy.com/media/x/giphy.gif', 'image'))
  assert.ok(trustedMediaUrl('https://drive.google.com/file/d/x/view', 'file'))
})

test('rejects everything else', () => {
  assert.equal(trustedMediaUrl('javascript:alert(1)', 'file'), null)
  assert.equal(trustedMediaUrl('https://evil.example/track.png', 'image'), null)
  assert.equal(trustedMediaUrl('https://vwgfohrtgharvqcndruw.supabase.co.evil.example/storage/v1/object/x', 'image'), null)
  assert.equal(trustedMediaUrl('https://media.giphy.com/x', 'file'), null)
  assert.equal(trustedMediaUrl('http://vwgfohrtgharvqcndruw.supabase.co/storage/v1/object/x', 'image'), null)
})
