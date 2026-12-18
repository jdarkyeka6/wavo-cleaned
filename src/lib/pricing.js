// Single source of truth for WavoX web pricing. Native iOS prices are read from StoreKit.
export const CURRENCY = 'AUD'

export const PLANS = {
  standard: {
    id: 'standard',
    label: 'Premium',
    name: 'WavoX Premium',
    price: 4.99,
    priceAud: 4.99,
    priceLabel: '$4.99 AUD / month',
    blurb: 'Customisation and everyday power tools.',
    tier: 'premium',
    requiresStudentDeclaration: false,
  },
  student: {
    id: 'student',
    label: 'Student',
    name: 'WavoX Premium — Student',
    price: 3.49,
    priceAud: 3.49,
    priceLabel: '$3.49 AUD / month',
    blurb: 'Same Premium, cheaper if you are at school.',
    tier: 'premium',
    requiresStudentDeclaration: true,
  },
  plus: {
    id: 'plus',
    label: 'Plus',
    name: 'WavoX Plus',
    price: 9.99,
    priceAud: 9.99,
    priceLabel: '$9.99 AUD / month',
    blurb: 'Everything in Premium plus AI chat summaries, Ask WavoX and voice-note transcription.',
    tier: 'plus',
    requiresStudentDeclaration: false,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    name: 'WavoX Pro',
    price: 19.99,
    priceAud: 19.99,
    priceLabel: '$19.99 AUD / month',
    blurb: 'Everything in Plus plus serious Space tools.',
    tier: 'pro',
    requiresStudentDeclaration: false,
  },
  black: {
    id: 'black',
    label: 'Black',
    name: 'WavoX Black',
    price: 99.99,
    priceAud: 99.99,
    priceLabel: '$99.99 AUD / month',
    blurb: 'Everything in Pro plus the highest limits, early access and an exclusive Black member identity.',
    tier: 'black',
    requiresStudentDeclaration: false,
  },
}

export const DEFAULT_PLAN = 'standard'
export const PLUS_PLAN = 'plus'
export const PRO_PLAN = 'pro'
export const BLACK_PLAN = 'black'

export function getPlan(id) {
  return PLANS[id] ?? PLANS[DEFAULT_PLAN]
}

export function formatPrice(amount) {
  return `$${Number(amount).toFixed(2).replace(/\.00$/, '')}`
}

export function formatMonthly(amount) {
  return `${formatPrice(amount)}/mo`
}

export function planPrice(id) {
  return formatMonthly(getPlan(id).price)
}

export function priceSubtitle(id = DEFAULT_PLAN) {
  const plan = getPlan(id)
  return `${formatMonthly(plan.price)}. ${plan.blurb}`
}

export const PLAN_IDS = Object.keys(PLANS)
