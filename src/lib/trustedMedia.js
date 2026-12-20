// Image, file and voice messages store a URL in `content`. The database can't
// stop someone inserting any URL there, so only render ones from places Wavo
// itself uploads to. Anything else is shown as plain text instead.
const SUPABASE_STORAGE = 'https://vwgfohrtgharvqcndruw.supabase.co/storage/v1/object/'
const GIPHY_HOST = /^media\d*\.giphy\.com$|^i\.giphy\.com$/
const DRIVE_HOSTS = new Set(['drive.google.com', 'drive.usercontent.google.com'])

export function trustedMediaUrl(value, kind = 'file') {
  const raw = String(value || '').trim()
  if (!raw) return null
  if (raw.startsWith('blob:')) return raw
  let url
  try { url = new URL(raw) } catch { return null }
  if (url.protocol !== 'https:') return null
  if (url.href.startsWith(SUPABASE_STORAGE)) return url.href
  if (kind === 'image' && GIPHY_HOST.test(url.hostname)) return url.href
  // Four legacy attachments still live on Google Drive.
  if (kind === 'file' && DRIVE_HOSTS.has(url.hostname)) return url.href
  return null
}
