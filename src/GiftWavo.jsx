import { useState } from 'react'
import { supabase } from './supabaseClient'
import { isNativeApp } from './lib/platform'

export default function GiftWavo() {
  const [plan,setPlan] = useState('standard')
  const [months,setMonths] = useState(1)
  const [discountCode,setDiscountCode] = useState('')
  const normalizedCode = discountCode.trim().toUpperCase()
  const test = normalizedCode === 'TEST' && plan === 'standard' && months === 1
  const invalidCode = Boolean(normalizedCode && normalizedCode !== 'TEST')
  function changeDiscountCode(value) {
    setDiscountCode(value)
    setNotice('')
    if (value.trim().toUpperCase() === 'TEST') {
      setPlan('standard')
      setMonths(1)
    }
  }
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
      if (!session) throw new Error('Sign in to your WavoX account first.')
      const response = await fetch('/api/gift',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({action,plan,months,code,sessionId,discountCode:discountCode.trim().toUpperCase()})})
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
    <a href="/profile">Back to WavoX</a><h1>🎁 Gift WavoX</h1>
    <p>Give someone a paid membership. One payment, no automatic renewal.</p>
    {!enabled && <><p role="status">Founder-only checkout test. Public gift purchases are not enabled.</p><button type="button" disabled={busy} onClick={()=>changeDiscountCode('TEST')}>Use founder test (A$0.50)</button></>}
    <label>Membership <select value={plan} onChange={e=>setPlan(e.target.value)}><option value="standard">Premium</option><option value="pro">Pro</option></select></label>
    <label>Duration <select value={months} onChange={e=>setMonths(Number(e.target.value))}>{[1,3,6,12].map(n=><option key={n} value={n}>{n} month(s)</option>)}</select></label>
    {!enabled && <><label>Discount code <input value={discountCode} onChange={e=>changeDiscountCode(e.target.value)} placeholder="Enter code" disabled={busy} /></label>
    {invalidCode && <p role="status">Unrecognised discount code. Enter TEST (four letters) for the founder checkout test.</p>}
    {normalizedCode === 'TEST' && !test && <p role="status">TEST only applies to one month of Premium. <button type="button" disabled={busy} onClick={()=>changeDiscountCode('TEST')}>Apply test configuration</button></p>}</>}
    <h2>A${(test?0.50:(plan==='pro'?1999:499)*months/100).toFixed(2)}</h2>
    {test && <p>One-time real A$0.50 payment. Founder account only.</p>}
    {enabled && <p role="status">Before buying: the recipient must have a free Wavo account with no previous billing history. Keep your gift code private and save your checkout confirmation link. Contact support for payment or redemption issues.</p>}
    <button className="primary-btn" disabled={(!enabled&&!test)||invalidCode||(normalizedCode==='TEST'&&!test)||busy} onClick={()=>request('buy')}>Buy gift</button>
    {sessionId && <button disabled={busy} onClick={()=>request('recover')}>Get my gift code</button>}
    {gift && <><textarea readOnly value={gift}/><button onClick={async()=>{try {await navigator.clipboard.writeText(gift);setNotice('Copied. Share privately with the recipient.')}catch{setNotice('Select and copy the code manually.')}}}>Copy gift code</button></>}
    <h2>Redeem a gift</h2><p>Initial release: recipients must have a free account without prior billing history.</p>
    <textarea value={code} onChange={e=>setCode(e.target.value)} placeholder="Paste your gift code" maxLength={300}/>
    <button className="primary-btn" disabled={busy||!code.trim()} onClick={()=>request('redeem')}>Redeem gift</button>
    {notice && <p role="status">{notice}</p>}
  </section></main>
}
