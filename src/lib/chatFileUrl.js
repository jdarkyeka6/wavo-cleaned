// Chat attachments live in the private "chat-files" bucket. Messages store a
// stable storage URL; to show a file we swap it for a short-lived signed URL,
// which only the people in that conversation can get.
import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'

const STORAGE_PATH = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/chat-files\/([^?#]+)/
const SIGN_SECONDS = 60 * 60
const REFRESH_MARGIN_MS = 5 * 60 * 1000

const cache = new Map() // path -> { url, expiresAt }
let pending = new Map() // path -> [resolve]
let flushTimer = null

export function chatFilePath(url) {
  const match = STORAGE_PATH.exec(String(url || ''))
  if (!match) return null
  try { return match[1].split('/').map(decodeURIComponent).join('/') } catch { return null }
}

function cachedUrl(path) {
  const hit = cache.get(path)
  return hit && hit.expiresAt - REFRESH_MARGIN_MS > Date.now() ? hit.url : null
}

async function flush() {
  flushTimer = null
  const batch = pending
  pending = new Map()
  const paths = [...batch.keys()]
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100)
    const { data } = await supabase.storage.from('chat-files').createSignedUrls(chunk, SIGN_SECONDS)
      .catch(() => ({ data: null }))
    const byPath = new Map((data || []).filter((row) => row?.signedUrl).map((row) => [row.path, row.signedUrl]))
    for (const path of chunk) {
      const url = byPath.get(path) || null
      if (url) cache.set(path, { url, expiresAt: Date.now() + SIGN_SECONDS * 1000 })
      for (const resolve of batch.get(path)) resolve(url)
    }
  }
}

// Returns a URL the browser can load. Non chat-files URLs come back unchanged;
// chat-files URLs come back signed, or null if the caller may not see them.
export function resolveChatFileUrl(url) {
  const path = chatFilePath(url)
  if (!path) return Promise.resolve(url || null)
  const hit = cachedUrl(path)
  if (hit) return Promise.resolve(hit)
  return new Promise((resolve) => {
    if (!pending.has(path)) pending.set(path, [])
    pending.get(path).push(resolve)
    if (!flushTimer) flushTimer = setTimeout(flush, 0)
  })
}

// React hook: undefined while loading, null if unavailable, else a usable URL.
export function useChatFileUrl(url) {
  const [resolved, setResolved] = useState({ key: null, value: undefined })
  const path = chatFilePath(url)
  const immediate = path ? cachedUrl(path) : (url || null)

  useEffect(() => {
    if (!path || cachedUrl(path)) return undefined
    let live = true
    resolveChatFileUrl(url).then((value) => { if (live) setResolved({ key: url, value }) })
    return () => { live = false }
  }, [url, path])

  if (immediate) return immediate
  return resolved.key === url ? resolved.value : undefined
}
