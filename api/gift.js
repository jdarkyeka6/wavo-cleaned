import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'

const MONTHS = new Set([1,3,6,12])
const PLANS = { standard: { label:'Premium', cents:499 }, pro:{ label:'Pro', cents:1999 } }
const hash = (value) => createHash('sha256').update(value).digest('hex')
const origin = 'https://www.wavo.lol'

export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store')
  if (req.method !== 'POST') return res.status(405).end()
  // Explicit launch gate: keep payments disabled until migration, refunds and
  // end-to-end test-mode checkout/redemption are verified.
  if (process.env.WAVO_GIFTS_ENABLED !== 'true') return res.status(503).json({error:'Gift Wavo is not available yet.'})
  try {
    const admin = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}})
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const token = (req.headers.authorization || '').replace(/^Bearer /i,'')
    if (!token) return res.status(401).json({error:'Sign in first.'})
    const {data:{user},error:authError} = await admin.auth.getUser(token)
    if (authError || !user) return res.status(401).json({error:'Sign in again.'})
    const {data:profile,error:profileError} = await admin.from('profiles').select('id,banned').eq('id',user.id).single()
    if (profileError || !profile || profile.banned) return res.status(403).json({error:'Account unavailable.'})
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}
    if (body.action === 'buy') {
      const plan = String(body.plan || '')
      const months = Number(body.months)
      if (!Object.hasOwn(PLANS,plan) || !MONTHS.has(months)) return res.status(400).json({error:'Choose a valid gift.'})
      const secret = randomBytes(24).toString('hex')
      const session = await stripe.checkout.sessions.create({
        mode:'payment', payment_method_types:['card'],
        client_reference_id:user.id,
        metadata:{wavo_gift:'1',plan,months:String(months),gift_secret:secret},
        line_items:[{quantity:1,price_data:{currency:'aud',unit_amount:PLANS[plan].cents*months,product_data:{name:`Wavo ${PLANS[plan].label} gift — ${months} month(s)`}}}],
        success_url:origin+'/gift?session_id={CHECKOUT_SESSION_ID}',
        cancel_url:origin+'/gift'
      })
      return res.json({url:session.url})
    }
    const claim = String(body.code || '').trim()
    const sessionId = body.action === 'recover' ? String(body.sessionId || '') : claim.split('.')[0]
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)) return res.status(400).json({error:'Invalid gift.'})
    const session = await stripe.checkout.sessions.retrieve(sessionId,{expand:['payment_intent.latest_charge']})
    const meta = session.metadata || {}
    const months = Number(meta.months)
    const plan = meta.plan
    const intent = session.payment_intent
    const charge = intent?.latest_charge
    if (session.mode !== 'payment' || session.payment_status !== 'paid' || meta.wavo_gift !== '1' ||
        !Object.hasOwn(PLANS,plan) || !MONTHS.has(months) || session.currency !== 'aud' ||
        session.amount_total !== PLANS[plan].cents*months || intent?.status !== 'succeeded' ||
        !charge || charge.refunded || charge.amount_refunded || charge.disputed || !/^[a-f0-9]{48}$/.test(meta.gift_secret || '')) {
      return res.status(400).json({error:'Gift is unpaid, invalid or no longer available.'})
    }
    if (body.action === 'recover') {
      if (session.client_reference_id !== user.id) return res.status(404).json({error:'Gift not found.'})
      return res.json({code:session.id+'.'+meta.gift_secret,plan,months})
    }
    if (body.action !== 'redeem' || claim.length > 300 || !timingSafeEqual(Buffer.from(hash(claim.split('.')[1] || ''),'hex'),Buffer.from(hash(meta.gift_secret),'hex'))) return res.status(400).json({error:'Invalid gift code.'})
    const {data,error} = await admin.rpc('redeem_wavo_gift',{p_session:session.id,p_user:user.id,p_plan:plan,p_months:months})
    if (error) return res.status(409).json({error:'Gift already redeemed or account is not eligible. Contact support if needed.'})
    return res.json({ok:true,until:data})
  } catch (error) {
    console.error('gift checkout failed',error?.code || error?.type || 'unknown')
    return res.status(400).json({error:'Gift request could not be completed.'})
  }
}
