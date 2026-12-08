import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Copy, KeyRound } from 'lucide-react'
import { supabase } from './supabaseClient'
import './admin-password-reset.css'

const HOST_ATTR = 'data-wavo-admin-password-reset-host'

async function invokeSupportPass(username) {
  const { data, error } = await supabase.functions.invoke('admin-create-support-code', {
    body: { username },
  })
  if (!error) return data || {}

  let message = ''
  try {
    const response = error?.context
    if (response?.clone) {
      const body = await response.clone().json()
      message = body?.message || body?.error || ''
    }
  } catch {}
  throw new Error(message || error?.message || 'Wavo could not create that support pass.')
}

export default function AdminPasswordReset() {
  const [host, setHost] = useState(null)
  const [username, setUsername] = useState('')
  const [code, setCode] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    const sync = () => {
      const search = document.querySelector('.admin-body .admin-search')
      const body = search?.parentElement
      if (!search || !body) {
        setHost((current) => current ? null : current)
        return
      }

      let next = body.querySelector(`[${HOST_ATTR}]`)
      if (!next) {
        next = document.createElement('div')
        next.setAttribute(HOST_ATTR, '')
        next.className = 'wavo-admin-password-reset-host'
        body.insertBefore(next, search)
      }
      setHost((current) => current === next ? current : next)
    }

    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [])

  async function copyCode(value = code) {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setSuccess('Copied to clipboard.')
    } catch {
      setSuccess('Code created. Copy it from the box below.')
    }
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSuccess('')
    setCode('')
    setExpiresAt('')

    const cleanUsername = username.trim()
    if (!cleanUsername) return setError('Enter a Wavo username.')

    setBusy(true)
    try {
      const result = await invokeSupportPass(cleanUsername)
      setCode(result.code || '')
      setExpiresAt(result.expiresAt || '')
      setSuccess(`One-time support pass ready for @${result.username || cleanUsername}. It works once for 5 minutes.`)
      if (result.code) await copyCode(result.code)
    } catch (err) {
      setError(err?.message || 'Wavo could not create that support pass.')
    } finally {
      setBusy(false)
    }
  }

  if (!host) return null

  return createPortal(
    <section className="admin-password-reset-card" aria-label="One-time support pass">
      <div className="admin-password-reset-head">
        <span className="admin-password-reset-icon"><KeyRound size={19}/></span>
        <div>
          <strong>One-time support password</strong>
          <span>Enter a username, generate the pass, then use it in the normal Wavo login.</span>
        </div>
      </div>

      <form className="admin-password-reset-form" onSubmit={submit}>
        <label>
          Username
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="Wavo username"
            disabled={busy}
            required
          />
        </label>

        {code && (
          <label>
            One-time password
            <div className="admin-password-reset-password-field">
              <input value={code} readOnly aria-label="Generated one-time password" />
              <button type="button" onClick={() => copyCode()} aria-label="Copy one-time password">
                <Copy size={16}/>
              </button>
            </div>
          </label>
        )}

        <div className="admin-password-reset-actions">
          <button type="submit" className="admin-password-submit" disabled={busy || !username.trim()}>
            <KeyRound size={15}/> {busy ? 'Generating…' : 'Generate one-time password'}
          </button>
        </div>

        {error && <div className="admin-password-reset-error">{error}</div>}
        {success && <div className="admin-password-reset-success"><CheckCircle2 size={16}/><span>{success}</span></div>}
        {expiresAt && <p className="admin-password-reset-note">Expires {new Date(expiresAt).toLocaleTimeString()} and is invalid immediately after one successful login.</p>}
      </form>
    </section>,
    host,
  )
}
