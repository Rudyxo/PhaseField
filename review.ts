// Shared, DOM-free review logic. Used by the browser review screen AND re-run by the server on confirm.
// Money rule: stored rupee values (stores.due, lines.price, visits.promised) are never rewritten.
// New calculations convert whole rupees to integer paise once (paise()) and stay in integers.
import { DAY, committedRupees, dayStart, istDate, sum, unitPaise, type Snapshot } from './model'
import type { RawLocation } from './location'

export class InputError extends Error {}

export const CARTON = 'carton'
export const MAX_QTY = 999
export const MAX_PROMISE_RUPEES = 10_000_000

export const normalized = (v: string) => v.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim()

// Keep punctuation and spacing from the original transcript in highlighted excerpts.
export function evidenceSpan(transcript: string, excerpt: string): [number,number] | null {
  const direct = transcript.indexOf(excerpt)
  if (direct >= 0 && excerpt) return [direct, direct + excerpt.length]
  const needle = normalized(excerpt)
  if (!needle) return null
  const offsets: number[] = []
  let haystack = '', pos = 0
  for (const ch of transcript) {
    const piece = /[\s\p{P}]/u.test(ch) ? ' ' : ch.normalize('NFKC').toLowerCase()
    if (piece !== ' ' || !haystack.endsWith(' ')) {
      haystack += piece
      for (let i = 0; i < piece.length; i++) offsets.push(pos)
    }
    pos += ch.length
  }
  const at = haystack.indexOf(needle)
  return at < 0 ? null : [offsets[at], offsets[at + needle.length] ?? transcript.length]
}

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
  if (!Number.isInteger(rupees) && Number.isFinite(rupees)) return inrPaise(Math.round(rupees * 100))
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
// Kal and parso can also refer to the past. Only use an explicit future verb in the same excerpt.
export function resolveDate(raw: string, visitDay: string, evidence = ''): string | null {
  if (!validIso(visitDay)) return null
  const t = raw.normalize('NFKC').toLowerCase().replace(/[.,!?;]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || VAGUE.test(t)) return null
  if (validIso(t)) return t
  const numeric = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (numeric) {
    const iso = numeric[3] + '-' + pad(+numeric[2]) + '-' + pad(+numeric[1])
    return validIso(iso) ? iso : null
  }
  const context = normalized(evidence)
  if (/^(kal|parso|parson)( ko| tak)?$/.test(t)) {
    if (!/\b(karenge|karega|karegi|karunga|karungi|denge|dega|degi|dunga|dungi|aayenge|will)\b/.test(context)
      || /\b(tha|thi|kiya|diya|nahi|nahin|shayad|maybe)\b/.test(context) || VAGUE.test(context)) return null
    return addDays(visitDay, t.startsWith('kal') ? 1 : 2)
  }
  const relative = t.match(/^(ek|do|teen|[1-9]\d?) din (?:ke )?baad$/)
  if (relative) return addDays(visitDay, ({ek:1,do:2,teen:3} as Record<string,number>)[relative[1]] ?? +relative[1])
  if (/\bnext (?:sun|mon|tues|wednes|thurs|fri|satur)day\b/.test(context)) return null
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

// Loose matches are suggestions only. Neither an abbreviation nor a typo selects a SKU.
const key = (s: string) => normalized(s).replaceAll(' ', '')
function closeName(a: string, b: string) {
  if (!a || !b) return false
  if (a === b) return true
  if (Math.min(a.length,b.length) < 4 || Math.abs(a.length-b.length) > 2) return false
  let prev = Array.from({length:b.length+1},(_,i)=>i)
  for (let i=0;i<a.length;i++) {
    const row = [i+1]
    for (let j=0;j<b.length;j++) row.push(Math.min(row[j]+1,prev[j+1]+1,prev[j]+Number(a[i]!==b[j])))
    prev=row
  }
  return prev[b.length] <= (a.length >= 7 ? 2 : 1)
}
export function suggestProducts(name: string, db: Snapshot) {
  const n = key(name.replace(/[₹\d].*$/, ''))
  return db.products.filter(p => {
    const m = key(p.name)
    const initials = normalized(p.name).split(' ').map(w => w[0]).join('')
    return n.length >= 2 && (initials === n || closeName(n,m) || (n.length >= 3 && (m.startsWith(n) || n.startsWith(m))))
  }).slice(0,6)
}

export interface OutletProposal {
  name: string; area: string; city: string; contact: string; phone: string; address: string; category: string
  balanceNote: string; useGPS: boolean; reviewed: string[]
}
export interface RequestInput {
  source: number | null; kind: 'unmapped' | 'competitor'; name: string; qty: number | null
  unit: string; brand: string; notes: string
}
const phoneDigits = (phone: string) => phone.replace(/\D/g, '').replace(/^(?:91|0)(?=\d{10}$)/,'')
export function duplicateOutlets(o: OutletProposal, db: Snapshot) {
  const name=key(o.name), area=key(o.area), phone=phoneDigits(o.phone)
  return db.stores.flatMap(s => {
    const samePhone = phone.length >= 7 && phoneDigits(s.phone) === phone
    const sameName = !!name && key(s.name) === name
    const sameArea = !!area && key(s.area) === area
    if (!samePhone && !sameName && !(sameArea && closeName(key(s.name),name))) return []
    return [{ store:s, blocked:samePhone || (sameName && sameArea), reason:samePhone ? 'same phone' : sameArea ? 'similar name and locality' : 'same name' }]
  })
}

export function proposalErrors(o: OutletProposal, db: Snapshot) {
  const errors: string[] = []
  if (![o.name,o.area,o.city].every(x=>/[\p{L}\p{N}]/u.test(x))) errors.push('Enter outlet name, locality and city.')
  if (o.phone.trim() && (!/^\+?[\d ()-]+$/.test(o.phone.trim()) || !/^\d{7,15}$/.test(phoneDigits(o.phone))))
    errors.push('Enter a valid phone number or leave it blank.')
  for (const {store,blocked} of duplicateOutlets(o,db)) {
    if (blocked) errors.push('Possible duplicate. Choose the existing outlet or correct the details for '+store.name+' · '+store.area+'.')
    else if (!o.reviewed.includes(store.id)) errors.push('Review the possible duplicate at '+store.name+' · '+store.area+'.')
  }
  return errors
}

// ---------- confirm payload ----------
export interface ConfirmPayload {
  draftId: string; revision: string; rep: string; shop: string; notes: string
  outlet?: OutletProposal
  requests?: RequestInput[]
  removed?: number[]
  lines: { sku: string; qty: unknown; unit: string; source?: number | null }[]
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
  const source = (v: unknown) => {
    if (v == null) return null
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= 40) throw new InputError('Invalid source line.')
    return v
  }
  const clean = (v: unknown, limit: number, label: string) =>
    str(v,limit,label,true).normalize('NFKC').replace(/\s+/g,' ').trim()
  let outlet: OutletProposal | undefined
  if (o.outlet != null) {
    const s = rec(o.outlet,'new outlet')
    const rawPhone = clean(s.phone,24,'Phone')
    if (rawPhone && !/^\+?[\d ()-]+$/.test(rawPhone)) throw new InputError('Enter a valid phone number or leave it blank.')
    const phone = rawPhone.replace(/[ ()-]/g,'')
    outlet = {
      name:clean(s.name,120,'Outlet name'), area:clean(s.area,80,'Locality'), city:clean(s.city,80,'City'),
      contact:clean(s.contact,80,'Contact'), phone, address:clean(s.address,200,'Address'),
      category:clean(s.category,80,'Category'), balanceNote:clean(s.balanceNote,300,'Balance observation'),
      useGPS:s.useGPS === true, reviewed:list(s.reviewed ?? [],40,'duplicate checks').map(v=>str(v,20,'Outlet ID'))
    }
  }
  return {
    outlet,
    removed:list(o.removed ?? [],40,'removed lines').map(v=>{
      const index=source(v)
      if (index===null) throw new InputError('Invalid removed line.')
      return index
    }),
    requests:list(o.requests ?? [],40,'product requests').map(r=>{
      const x=rec(r,'product request')
      if (x.kind !== 'competitor' && x.kind !== 'unmapped') throw new InputError('Choose a product request type.')
      if (x.qty != null && typeof x.qty !== 'number') throw new InputError('Invalid requested quantity.')
      return {source:source(x.source),kind:x.kind,name:clean(x.name,300,'Requested product'),qty:typeof x.qty==='number'?x.qty:null,
        unit:clean(x.unit,80,'Reported unit'), brand:clean(x.brand,80,'Brand'), notes:clean(x.notes,300,'Request notes')}
    }),
    draftId: str(o.draftId, 36, 'Draft ID'), revision: str(o.revision, 64, 'Revision'),
    rep: str(o.rep, 20, 'Representative'), shop: str(o.shop, 20, 'Store', true), notes: str(o.notes, 500, 'Notes', true),
    lines: list(o.lines, 40, 'order lines').map(r => {
      const x = rec(r, 'order line')
      return { sku: str(x.sku, 20, 'Product', true), qty: x.qty, unit: str(x.unit, 20, 'Unit', true), source:source(x.source) }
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
    return prod && normUnit(l.unit) === CARTON && qtyError(l.qty) === null ? (l.qty as number) * unitPaise(prod) : 0
  })
  const promisePaise = sum(p.promises, x => validAmount(x.amount) ? paise(x.amount) : 0)
  return { orderPaise, promisePaise }
}

// Every blocking validation message. Empty array means the payload may be confirmed.
export function reviewErrors(p: ConfirmPayload, db: Snapshot): string[] {
  const errs: string[] = []
  const shop = db.stores.find(s => s.id === p.shop)
  if (p.outlet) {
    if (p.shop) errs.push('Choose an existing outlet or register a new one, not both.')
    errs.push(...proposalErrors(p.outlet,db))
    if (p.promises.length) errs.push('A new outlet starts at ₹0. Remove payment promises and record any reported balance as an unverified observation.')
    if (p.outlet.useGPS && p.location?.source !== 'device') errs.push('Capture device location or clear the outlet GPS checkbox.')
  }
  else if (!p.shop) errs.push('Select the customer store before confirming.')
  else if (!shop) errs.push('The selected store does not exist.')
  if (!db.reps.some(r => r.id === p.rep)) errs.push('Choose a valid field representative.')
  const seen = new Set<string>()
  for (const r of p.requests ?? []) {
    if (!r.name.trim()) errs.push('Name each unbooked product request.')
    if (r.qty !== null && (!Number.isFinite(r.qty) || r.qty <= 0 || r.qty > 1000000))
      errs.push('Use a positive requested quantity up to 1,000,000 or leave it blank.')
  }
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
  for (const d of p.declined) {
    if (d.sku && !db.products.some(x => x.id === d.sku)) errs.push('Unknown declined product.')
    if (d.sku ? seen.has(d.sku) : productCandidates(d.name,db).some(p => seen.has(p.id)))
      errs.push('“' + d.name + '” is both declined and ordered. Remove it from the order.')
  }
  p.promises.forEach((x, i) => {
    const n = 'Payment promise ' + (i + 1) + ': '
    if (!validAmount(x.amount)) errs.push(n + 'enter a whole-rupee amount from ₹1 to ' + inr(MAX_PROMISE_RUPEES) + '.')
    if (!x.date) errs.push(n + 'choose a date' + (x.dateText ? ' (the note said “' + x.dateText + '”, which could not be resolved)' : '') + '.')
    else if (!validIso(x.date)) errs.push(n + 'the date is invalid.')
    else if (x.date < db.today) errs.push(n + 'the date cannot be in the past.')
  })
  if (shop) {
    const available = paise(shop.due - committedRupees(db, shop.id))
    const now = totals(p, db).promisePaise
    if (now > available) errs.push('Promised ' + inrPaise(now) + ' exceeds the uncommitted balance of ' + inrPaise(available) + '.')
  }
  p.followUps.forEach((f, i) => {
    if (f.date && !validIso(f.date)) errs.push('Follow-up ' + (i + 1) + ': the date is invalid.')
    else if (f.date && f.date < db.today) errs.push('Follow-up ' + (i + 1) + ': the date cannot be in the past.')
  })
  if (!p.notes && !p.lines.length && !p.requests?.length && !p.promises.length && !p.followUps.length && !p.alerts.length)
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
      out.push('• ' + l.name + (l.pack ? ' (' + l.pack + ')' : '') + ' × ' + l.qty + ' ' + (l.qty === 1 ? l.unit : l.unit + 's') + ' — ' + inrPaise(l.amountPaise))
    out.push('Order total: ' + inrPaise(s.totalPaise))
  }
  for (const x of s.promises) out.push('', 'Payment: as discussed, ' + inrPaise(x.amountPaise) + ' by ' + readableDate(x.date) + '.')
  if (s.followUpDate) out.push('', 'We will follow up with you on ' + readableDate(s.followUpDate) + '.')
  out.push('', 'Thank you for your support!')
  return out.join('\n')
}
