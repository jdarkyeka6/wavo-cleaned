import { useState } from 'react'
import { supabase } from './supabaseClient'
import { isNativeApp } from './lib/platform'

export default function GiftWavo() {
  const [plan,setPlan] = useState('standard')
  const [months,setMonths] = useState(1)
  const [code,setCode] = useState('')
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const [gift,setGift] = useState('')
  const sessionId = new URLSearchParams(window.location.search).get('session_id')
  const enabled = import.meta.env.VITE_WAVO_GIFTS_ENABLED === 'true'
  async function request(action) {
    setBusy(true); setNotice('')
    try {
      const {data:{session}} = await supabase.auth.getSession()
      if (!session) throw new Error('Sign in to your Wavo account first.')
      const response = await fetch('/api/gift',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action,plan,months,code,sessionId})})
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Gift request failed.')
      if (result.url) window.location.assign(result.url)
      else if (result.code) setGift(result.code)
      else setNotice('Gift redeemed. Membership ends '+new Date(result.until).toLocaleDateString()+'.')
    } catch(error) {setNotice(error.message)}
    finally {setBusy(false)}
  }
  if (isNativeApp) return null
  return <main className="auth-page"><section className="auth-card" style={{maxWidth:580}}>
    <a href="/profile">Back to Wavo</a><h1>🎁 Gift Wavo</h1>
    <p>Give someone a paid membership. One payment, no automatic renewal.</p>
    {!enabled && <p role="status">Gift Wavo is coming soon. Payments are not enabled.</p>}
    <label>Membership <select value={plan} onChange={e=>setPlan(e.target.value)}><option value="standard">Premium</option><option value="pro">Pro</option></select></label>
    <label>Duration <select value={months} onChange={e=>setMonths(Number(e.target.value))}>{[1,3,6,12].map(n=><option key={n} value={n}>{n} month(s)</option>)}</select></label>
    <h2>A${((plan==='pro'?1999:499)*months/100).toFixed(2)}</h2>
    <button className="primary-btn" disabled={!enabled||busy} onClick={()=>request('buy')}>Buy gift</button>
    {sessionId && <button disabled={!enabled||busy} onClick={()=>request('recover')}>Get my gift code</button>}
    {gift && <><textarea readOnly value={gift}/><button onClick={async()=>{try {await navigator.clipboard.writeText(gift);setNotice('Copied. Share privately with the recipient.')}catch{setNotice('Select and copy the code manually.')}}}>Copy gift code</button></>}
    <h2>Redeem a gift</h2><p>Initial release: recipients must have a free account without prior billing history.</p>
    <textarea value={code} onChange={e=>setCode(e.target.value)} placeholder="Paste your gift code" maxLength={300}/>
    <button className="primary-btn" disabled={!enabled||busy||!code.trim()} onClick={()=>request('redeem')}>Redeem gift</button>
    {notice && <p role="status">{notice}</p>}
  </section></main>
}
