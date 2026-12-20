// Shared, DOM-free review logic. Used by the browser review screen AND re-run by the server on confirm.
// Money rule: stored rupee values (stores.due, lines.price, visits.promised) are never rewritten.
// New calculations convert whole rupees to integer paise once (paise()) and stay in integers.
import { DAY, committedRupees, dayStart, istDate, sum, type Snapshot } from './model'
import type { RawLocation } from './location'

export class InputError extends Error {}

export const CARTON = 'carton'
export const MAX_QTY = 999
export const MAX_PROMISE_RUPEES = 10_000_000

export const normalized = (v: string) => v.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim()

// The catalogue sells (and prices) in cartons only. Anything else is blocked, never converted.
export const normUnit = (u: string | null | undefined) => {
  const t = (u ?? '').trim().toLowerCase()
  return ['carton', 'cartons', 'ctn', 'ctns'].includes(t) ? CARTON : t
}

export function qtyError(q: unknown): string | null {
  if (q === null || q === undefined || q === '') return 'Enter a quantity.'
  if (typeof q !== 'number') return 'Quantity must be a number.'
  if (!Number.isFinite(q)) return 'Quantity must be a finite number.'
  if (q < 0) return 'Quantity cannot be negative.'
  if (q === 0) return 'Quantity must be at least 1. Remove the line instead.'
  if (!Number.isInteger(q)) return 'Quantity must be a whole number of cartons.'
  if (q > MAX_QTY) return 'Quantity cannot exceed ' + MAX_QTY + ' cartons.'
  return null
}

// ---------- money (integer paise for new calculations) ----------
export const paise = (rupees: number) => rupees * 100
export function inr(rupees: number) {
  const s = String(Math.trunc(Math.abs(rupees)))
  const grouped = s.length > 3 ? s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3) : s
  return (rupees < 0 ? '-' : '') + '₹' + grouped
}
export function inrPaise(p: number) {
  const cents = Math.abs(p % 100)
  return cents ? inr(Math.trunc(p / 100)) + '.' + String(cents).padStart(2, '0') : inr(Math.trunc(p / 100))
}

// ---------- dates (always IST calendar days) ----------
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
export const readableDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return d + ' ' + MONTHS[m - 1] + ' ' + y
}
export const validIso = (d: unknown): d is string =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayStart(d)) && istDate(dayStart(d)) === d
const addDays = (iso: string, n: number) => istDate(dayStart(iso) + n * DAY)
const weekday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay()
const pad = (n: number) => String(n).padStart(2, '0')
const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  ravivar: 0, somvar: 1, mangalvar: 2, budhvar: 3, guruvar: 4, veervar: 4, shukravar: 5, shanivar: 6
}
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const MONTHS_LC = MONTHS.map(m => m.toLowerCase())
const VAGUE = /\b(soon|later|whenever|sometime|some time|eventually|asap|jaldi|baad mein|baad me|kabhi|next week|next month|this week|this month|few days|couple of days|possible)\b/

// Deterministic resolver. Returns an ISO date (IST) or null. null means "leave unresolved".
// Deliberately unsupported (ambiguous): "kal", "parso" (Hindi: yesterday or tomorrow), "next <weekday>".
export function resolveDate(raw: string, visitDay: string): string | null {
  if (!validIso(visitDay)) return null
  const t = raw.normalize('NFKC').toLowerCase().replace(/[.,!?;]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || VAGUE.test(t)) return null
  if (validIso(t)) return t
  if (t === 'today' || t === 'aaj') return visitDay
  if (t === 'tomorrow') return addDays(visitDay, 1)
  if (t === 'day after tomorrow') return addDays(visitDay, 2)
  let m = t.match(/^(?:in |after )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten) days?(?: later| from now)?$/)
  if (m) {
    const n = NUMBERS[m[1]] ?? Number(m[1])
    return n >= 1 ? addDays(visitDay, n) : null
  }
  m = t.match(new RegExp('^(?:on |this |coming )?(' + Object.keys(WEEKDAYS).join('|') + ')(?: ko)?$'))
  if (m) {
    let n = (WEEKDAYS[m[1]] - weekday(visitDay) + 7) % 7
    if (n === 0) n = 7
    return addDays(visitDay, n)
  }
  const months = MONTHS_LC.join('|')
  let day: number | undefined, month: number | undefined, year: number | undefined
  m = t.match(new RegExp('^(\\d{1,2})(?:st|nd|rd|th)? (' + months + ')(?: (\\d{4}))?$'))
  if (m) { day = +m[1]; month = MONTHS_LC.indexOf(m[2]); year = m[3] ? +m[3] : undefined }
  else {
    m = t.match(new RegExp('^(' + months + ') (\\d{1,2})(?:st|nd|rd|th)?(?: (\\d{4}))?$'))
    if (m) { month = MONTHS_LC.indexOf(m[1]); day = +m[2]; year = m[3] ? +m[3] : undefined }
  }
  if (month !== undefined && day !== undefined) {
    const make = (y: number) => y + '-' + pad(month! + 1) + '-' + pad(day!)
    let iso = make(year ?? +visitDay.slice(0, 4))
    if (!validIso(iso)) return null
    if (!year && iso < visitDay) { iso = make(+visitDay.slice(0, 4) + 1); if (!validIso(iso)) return null }
    return iso
  }
  return null
}

// ---------- candidate matching (the database stays authoritative) ----------
export const storeCandidates = (name: string, db: Snapshot) => {
  const n = normalized(name)
  if (!n) return []
  return db.stores.filter(s => { const m = normalized(s.name); return m === n || m.includes(n) || n.includes(m) })
}
export const productCandidates = (name: string, db: Snapshot) => {
  const n = normalized(name)
  if (!n) return []
  return db.products.filter(p => n.includes(normalized(p.name)))
}

// ---------- confirm payload ----------
export interface ConfirmPayload {
  draftId: string; revision: string; rep: string; shop: string; notes: string
  lines: { sku: string; qty: unknown; unit: string }[]
  declined: { sku: string | null; name: string; evidence: string }[]
  promises: { person: string; action: string; amount: unknown; date: string | null; dateText: string; evidence: string }[]
  followUps: { detail: string; date: string | null; dateText: string; evidence: string }[]
  alerts: { kind: 'competitor' | 'stock-out'; detail: string; evidence: string }[]
  // Raw reading only. The server classifies it against the registered outlet and ignores any client verdict.
  location: RawLocation | null
}

// Structural checks for untrusted JSON. Semantic checks live in reviewErrors.
export function normalizePayload(raw: unknown): ConfirmPayload {
  const rec = (v: unknown, label: string) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new InputError('Invalid ' + label + '.')
    return v as Record<string, unknown>
  }
  const str = (v: unknown, limit: number, label: string, optional = false) => {
    if (v === undefined || v === null) { if (optional) return ''; throw new InputError(label + ' is required.') }
    if (typeof v !== 'string' || v.length > limit) throw new InputError(label + ' is invalid or too long.')
    return v.trim()
  }
  const list = (v: unknown, max: number, label: string) => {
    if (!Array.isArray(v) || v.length > max) throw new InputError('Check ' + label + '.')
    return v
  }
  const date = (v: unknown) => {
    if (v === undefined || v === null || v === '') return null
    if (typeof v !== 'string' || v.length > 10) throw new InputError('Invalid date.')
    return v
  }
  const location = (v: unknown): RawLocation | null => {
    if (v === undefined || v === null) return null
    const x = rec(v, 'location')
    if (x.source !== 'device' && x.source !== 'sample') throw new InputError('Invalid location source.')
    const n = (k: string) => typeof x[k] === 'number' && Number.isFinite(x[k]) ? x[k] as number : NaN
    return { lat: n('lat'), lng: n('lng'), accuracy: n('accuracy'), capturedAt: n('capturedAt'), source: x.source }
  }
  const o = rec(raw, 'form')
  return {
    draftId: str(o.draftId, 36, 'Draft ID'), revision: str(o.revision, 64, 'Revision'),
    rep: str(o.rep, 20, 'Representative'), shop: str(o.shop, 20, 'Store', true), notes: str(o.notes, 500, 'Notes', true),
    lines: list(o.lines, 40, 'order lines').map(r => {
      const x = rec(r, 'order line')
      return { sku: str(x.sku, 20, 'Product', true), qty: x.qty, unit: str(x.unit, 20, 'Unit', true) }
    }),
    declined: list(o.declined, 40, 'declined items').map(r => {
      const x = rec(r, 'declined item')
      return { sku: x.sku === null || x.sku === undefined ? null : str(x.sku, 20, 'Product'), name: str(x.name, 120, 'Declined item'), evidence: str(x.evidence, 300, 'Evidence', true) }
    }),
    promises: list(o.promises, 10, 'payment promises').map(r => {
      const x = rec(r, 'payment promise')
      return { person: str(x.person, 80, 'Person', true), action: str(x.action, 200, 'Action', true), amount: x.amount,
        date: date(x.date), dateText: str(x.dateText, 100, 'Date wording', true), evidence: str(x.evidence, 300, 'Evidence', true) }
    }),
    followUps: list(o.followUps, 20, 'follow-ups').map(r => {
      const x = rec(r, 'follow-up')
      return { detail: str(x.detail, 200, 'Follow-up'), date: date(x.date), dateText: str(x.dateText, 100, 'Date wording', true), evidence: str(x.evidence, 300, 'Evidence', true) }
    }),
    alerts: list(o.alerts, 20, 'alerts').map(r => {
      const x = rec(r, 'alert')
      if (x.kind !== 'competitor' && x.kind !== 'stock-out') throw new InputError('Invalid alert type.')
      return { kind: x.kind, detail: str(x.detail, 200, 'Alert'), evidence: str(x.evidence, 300, 'Evidence', true) }
    }),
    location: location(o.location)
  }
}

const validAmount = (a: unknown): a is number => typeof a === 'number' && Number.isInteger(a) && a > 0 && a <= MAX_PROMISE_RUPEES

export function totals(p: ConfirmPayload, db: Snapshot) {
  const orderPaise = sum(p.lines, l => {
    const prod = db.products.find(x => x.id === l.sku)
    return prod && qtyError(l.qty) === null ? (l.qty as number) * paise(prod.price) : 0
  })
  const promisePaise = sum(p.promises, x => validAmount(x.amount) ? paise(x.amount) : 0)
  return { orderPaise, promisePaise }
}

// Every blocking validation message. Empty array means the payload may be confirmed.
export function reviewErrors(p: ConfirmPayload, db: Snapshot): string[] {
  const errs: string[] = []
  const shop = db.stores.find(s => s.id === p.shop)
  if (!p.shop) errs.push('Select the customer store before confirming.')
  else if (!shop) errs.push('The selected store does not exist.')
  if (!db.reps.some(r => r.id === p.rep)) errs.push('Choose a valid field representative.')
  const seen = new Set<string>()
  p.lines.forEach((l, i) => {
    const n = 'Order line ' + (i + 1) + ': '
    if (!l.sku) errs.push(n + 'choose a product.')
    else if (!db.products.some(x => x.id === l.sku)) errs.push(n + 'unknown product ' + l.sku + '.')
    else if (seen.has(l.sku)) errs.push(n + 'this product appears twice. Merge or remove one line.')
    else seen.add(l.sku)
    if (!l.unit) errs.push(n + 'choose the unit. The catalogue sells in cartons.')
    else if (normUnit(l.unit) !== CARTON) errs.push(n + 'unit “' + l.unit + '” is not supported. The catalogue sells in cartons, so enter the quantity in cartons.')
    const q = qtyError(l.qty)
    if (q) errs.push(n + q)
  })
  for (const d of p.declined) if (d.sku && seen.has(d.sku)) errs.push('“' + d.name + '” is both declined and ordered. Remove one of them.')
  p.promises.forEach((x, i) => {
    const n = 'Payment promise ' + (i + 1) + ': '
    if (!validAmount(x.amount)) errs.push(n + 'enter a whole-rupee amount from ₹1 to ' + inr(MAX_PROMISE_RUPEES) + '.')
    if (!x.date) errs.push(n + 'choose a date' + (x.dateText ? ' (the note said “' + x.dateText + '”, which could not be resolved)' : '') + '.')
    else if (!validIso(x.date)) errs.push(n + 'the date is invalid.')
    else if (x.date < db.today) errs.push(n + 'the date cannot be in the past.')
  })
  if (shop) {
    const already = committedRupees(db, shop.id)
    const now = sum(p.promises, x => validAmount(x.amount) ? x.amount : 0)
    if (now > shop.due - already) errs.push('Promised ' + inr(now) + ' exceeds the uncommitted balance of ' + inr(shop.due - already) + '.')
  }
  p.followUps.forEach((f, i) => {
    if (f.date && !validIso(f.date)) errs.push('Follow-up ' + (i + 1) + ': the date is invalid.')
    else if (f.date && f.date < db.today) errs.push('Follow-up ' + (i + 1) + ': the date cannot be in the past.')
  })
  if (!p.notes && !p.lines.length && !p.promises.length && !p.followUps.length && !p.alerts.length)
    errs.push('Enter a note, order, promise, follow-up or alert.')
  return errs
}

// ---------- WhatsApp draft: explicit allowlist ----------
// Only the fields below can ever appear in a customer message. Notes, alerts, competitor info,
// transcripts, GPS, contacts, balances and confidence scores are not part of this type on purpose.
export interface SafeSummary {
  store: string
  lines: { name: string; pack: string; qty: number; unit: string; amountPaise: number }[]
  totalPaise: number
  promises: { amountPaise: number; date: string }[]
  followUpDate: string | null
}
export function whatsappDraft(s: SafeSummary): string {
  const out = ['Namaste ' + s.store + ' team,', '', 'Thank you for your time today.']
  if (s.lines.length) {
    out.push('', 'Order confirmed:')
    for (const l of s.lines)
      out.push('• ' + l.name + ' (' + l.pack + ') × ' + l.qty + ' ' + (l.qty === 1 ? l.unit : l.unit + 's') + ' — ' + inrPaise(l.amountPaise))
    out.push('Order total: ' + inrPaise(s.totalPaise))
  }
  for (const x of s.promises) out.push('', 'Payment: as discussed, ' + inrPaise(x.amountPaise) + ' by ' + readableDate(x.date) + '.')
  if (s.followUpDate) out.push('', 'We will follow up with you on ' + readableDate(s.followUpDate) + '.')
  out.push('', 'Thank you for your support!')
  return out.join('\n')
}
