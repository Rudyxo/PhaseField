// Deterministic manager and rep intelligence derived only from the SQLite snapshot. No AI call, no DOM.
import { DAY, dayStart, istDate, sum, type FollowUpView, type LocationView, type PromiseView, type Snapshot, type Store, type Visit } from './model'
import { inr, inrPaise, readableDate } from './review'

export type IssueKind = 'overdue-promise' | 'upcoming-promise' | 'overdue-followup' | 'upcoming-followup'
  | 'stock-out' | 'competitor' | 'clarification' | 'stale-outlet'
export interface Issue {
  kind: IssueKind; label: string; detail: string; weight: number; visit: string; rep: string
  amountPaise: number | null; dueDate: string | null; next: string
}
export interface ActionItem {
  shop: string; name: string; area: string; rep: string; assignedRep: string
  score: number; primary: Issue; issues: Issue[]; visit: string
}

const addDays = (iso: string, n: number) => istDate(dayStart(iso) + n * DAY)
const dateOf = (ms: number) => readableDate(istDate(ms))

// Ranking rules (transparent, highest first). Score = strongest issue weight + 5 per extra issue (max 15).
//   overdue promise      100 + 1 per ₹1,000 unpaid (max +50)
//   overdue follow-up     80
//   promise due <= 2 d    70      follow-up due <= 3 d  55      promise due <= 7 d  50
//   stock-out             45      competitor offer      40      open AI questions   30
//   no visit in 7+ days with dues 25
export const RULES = [
  'Overdue payment promise: 100 + ₹1,000 steps of unpaid amount',
  'Overdue follow-up: 80', 'Promise due within 2 days: 70', 'Follow-up due within 3 days: 55', 'Promise due within 7 days: 50',
  'Stock-out (14 days): 45', 'Competitor offer (14 days): 40', 'Open AI questions (14 days): 30', 'No visit for 7+ days with dues: 25'
]

// Resolve only a payment-only reminder for one unambiguous commitment.
// Keep the original follow-up in the visit history, including after settlement.
export function paymentSettled(db: Snapshot, f: FollowUpView): boolean {
  if (!f.dueDate || !/^(?:follow[ -]?up (?:on )?(?:the )?payment|payment follow[ -]?up|payment reminder|collect payment)(?: (?:on )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))?[.!]?$/i.test(f.detail.trim())) return false
  const linked = db.promises.filter(p => p.visit === f.visit && p.shop === f.shop && p.dueDate === f.dueDate)
  return linked.length === 1 && linked[0].remainingPaise === 0
}

export function shopIssues(db: Snapshot, shop: Store): Issue[] {
  const today = db.today
  const in2 = addDays(today, 2), in3 = addDays(today, 3), in7 = addDays(today, 7)
  const recent = dayStart(today) - 14 * DAY
  const at = new Map(db.visits.map(v => [v.id, v.at]))
  const out: Issue[] = []
  for (const p of db.promises) {
    if (p.shop !== shop.id || p.remainingPaise <= 0 || p.dueDate > in7) continue
    const who = p.person || 'the customer'
    if (p.dueDate < today) out.push({
      kind: 'overdue-promise', label: 'Overdue payment promise', weight: 100 + Math.min(50, Math.floor(p.remainingPaise / 100000)),
      detail: inrPaise(p.remainingPaise) + ' unpaid of ' + inrPaise(p.amountPaise) + ' promised by ' + readableDate(p.dueDate) + '. A promise is not a received payment.',
      visit: p.visit, rep: p.rep, amountPaise: p.remainingPaise, dueDate: p.dueDate,
      next: 'Contact ' + who + ' about the unpaid ' + inrPaise(p.remainingPaise) + ' and agree a firm date.'
    })
    else out.push({
      kind: 'upcoming-promise', label: 'Payment promise due soon', weight: p.dueDate <= in2 ? 70 : 50,
      detail: inrPaise(p.remainingPaise) + ' promised by ' + readableDate(p.dueDate) + '.',
      visit: p.visit, rep: p.rep, amountPaise: p.remainingPaise, dueDate: p.dueDate,
      next: 'Remind ' + who + ' before ' + readableDate(p.dueDate) + '.'
    })
  }
  for (const f of db.followUps) {
    if (f.shop !== shop.id || !f.dueDate || f.dueDate > in3 || paymentSettled(db, f)) continue
    out.push({
      kind: f.dueDate < today ? 'overdue-followup' : 'upcoming-followup',
      label: f.dueDate < today ? 'Overdue follow-up' : 'Follow-up due soon', weight: f.dueDate < today ? 80 : 55,
      detail: f.detail + ' (due ' + readableDate(f.dueDate) + ')', visit: f.visit, rep: f.rep, amountPaise: null, dueDate: f.dueDate,
      next: 'Complete: ' + f.detail
    })
  }
  for (const a of db.alerts) {
    if (a.shop !== shop.id || (at.get(a.visit) ?? 0) < recent) continue
    const stock = a.kind === 'stock-out'
    out.push({
      kind: a.kind, label: stock ? 'Stock-out reported' : 'Competitor offer reported', weight: stock ? 45 : 40,
      detail: a.detail + ' · reported ' + dateOf(at.get(a.visit) ?? 0), visit: a.visit, rep: a.rep, amountPaise: null, dueDate: null,
      next: stock ? 'Check replenishment and confirm availability with the distributor.' : 'Review the offer and decide whether a counter-scheme is needed.'
    })
  }
  for (const v of db.visits) {
    const n = db.questions[v.id] ?? 0
    if (v.shop !== shop.id || n < 1 || v.at < recent) continue
    out.push({
      kind: 'clarification', label: 'Visit needs clarification', weight: 30, visit: v.id, rep: v.rep, amountPaise: null, dueDate: null,
      detail: n + ' question' + (n === 1 ? ' was' : 's were') + ' left open in the AI draft for this visit.',
      next: 'Ask the representative to clarify the open questions.'
    })
  }
  const last = db.visits.find(v => v.shop === shop.id)
  const days = last ? Math.floor((dayStart(today) - dayStart(istDate(last.at))) / DAY) : null
  if (shop.due > 0 && (days === null || days >= 7)) out.push({
    kind: 'stale-outlet', label: 'Outlet needs a visit', weight: 25, visit: last?.id ?? '', rep: shop.rep, amountPaise: null, dueDate: null,
    detail: (days === null ? 'No confirmed visit yet' : 'No confirmed visit for ' + days + ' days') + ' · ' + inr(shop.due) + ' outstanding.',
    next: 'Schedule a visit and review the outstanding balance.'
  })
  return out.sort((a, b) => b.weight - a.weight || a.kind.localeCompare(b.kind) || a.visit.localeCompare(b.visit))
}

// One entry per customer. Related issues from the same visit collapse into one row, while independent
// unresolved commitments stay listed individually inside it.
export function actionQueue(db: Snapshot): ActionItem[] {
  const items: ActionItem[] = []
  for (const s of db.stores) {
    const issues = shopIssues(db, s)
    if (!issues.length) continue
    const primary = issues[0]
    items.push({ shop: s.id, name: s.name, area: s.area, rep: primary.rep, assignedRep: s.rep,
      score: primary.weight + Math.min(15, 5 * (issues.length - 1)), primary, issues, visit: primary.visit })
  }
  return items.sort((a, b) => b.score - a.score || a.shop.localeCompare(b.shop))
}

export interface Brief {
  shop: string; name: string; area: string; assignedRep: string; outstanding: number
  last: { at: number; rep: string; outcome: string; visit: string } | null
  promises: PromiseView[]; orders: { visit: string; at: number; total: number; summary: string }[]
  followUps: FollowUpView[]; stockOuts: { detail: string; at: number; rep: string; visit: string }[]
  competitors: { detail: string; at: number; rep: string; visit: string }[]; next: string
}
const outcome = (v: Visit) => v.total ? 'Order booked · ' + inr(v.total) : v.promised ? 'Payment promise only · ' + inr(v.promised) : 'Visit without an order'

export function preVisitBrief(db: Snapshot, shopId: string): Brief | null {
  const s = db.stores.find(x => x.id === shopId)
  if (!s) return null
  const visits = db.visits.filter(v => v.shop === shopId)
  const name = (sku: string) => db.products.find(p => p.id === sku)?.name ?? sku
  const recent = new Set(visits.slice(0, 3).map(v => v.id))
  const at = new Map(visits.map(v => [v.id, v.at]))
  const mine = (kind: 'stock-out' | 'competitor') => db.alerts.filter(a => a.shop === shopId && a.kind === kind)
    .map(a => ({ detail: a.detail, at: at.get(a.visit) ?? 0, rep: a.rep, visit: a.visit })).sort((a, b) => b.at - a.at).slice(0, 3)
  const issues = shopIssues(db, s)
  const last = visits[0]
  return {
    shop: s.id, name: s.name, area: s.area, assignedRep: s.rep, outstanding: s.due,
    last: last ? { at: last.at, rep: last.rep, outcome: outcome(last), visit: last.id } : null,
    promises: db.promises.filter(p => p.shop === shopId && p.remainingPaise > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    orders: visits.filter(v => v.total > 0).slice(0, 3).map(v => ({ visit: v.id, at: v.at, total: v.total,
      summary: v.lines.map(l => name(l.sku) + ' ×' + l.qty).join(', ') })),
    followUps: db.followUps.filter(f => f.shop === shopId && recent.has(f.visit) && !paymentSettled(db, f))
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')).slice(0, 4),
    stockOuts: mine('stock-out'), competitors: mine('competitor'),
    next: issues[0]?.next ?? 'Review shelf stock, confirm pending orders and ask about payment timing.'
  }
}

const missing = (visit: string): LocationView =>
  ({ visit, source: null, status: 'unknown', reason: 'No location was captured for this visit.', distanceM: null, accuracyM: null, capturedAt: null })
export function locationFor(db: Snapshot, visit: string) { return db.locations.find(l => l.visit === visit) ?? missing(visit) }

// Denominator is every confirmed visit in the period. Unknown is never dropped. Sample data is its own bucket.
export function locationCoverage(db: Snapshot, visits: Visit[]) {
  const by = new Map(db.locations.map(l => [l.visit, l]))
  const rows = visits.map(v => ({ visit: v, loc: by.get(v.id) ?? missing(v.id) }))
  const sample = rows.filter(r => r.loc.source === 'sample')
  const device = rows.filter(r => r.loc.source !== 'sample')
  return { total: rows.length, rows, sample: sample.length,
    near: device.filter(r => r.loc.status === 'near').length,
    outside: device.filter(r => r.loc.status === 'outside').length,
    unknown: device.filter(r => r.loc.status === 'unknown').length }
}

export function managerMetrics(db: Snapshot, period: number) {
  const start = dayStart(db.today) - (period - 1) * DAY
  const visits = db.visits.filter(v => v.at >= start)
  const ids = new Set(visits.map(v => v.id))
  const open = db.promises.filter(p => p.remainingPaise > 0)
  const overdue = open.filter(p => p.dueDate < db.today)
  const week = addDays(db.today, 7)
  const receipts = db.promises.flatMap(p => p.receipts).filter(r => r.at >= start)
  return {
    visits, orders: visits.filter(v => v.total > 0), booked: sum(visits, v => Math.round(v.total*100))/100,
    outlets: new Set(visits.map(v => v.shop)).size,
    openPromises: open, openPaise: sum(open, p => p.remainingPaise),
    overdue, overduePaise: sum(overdue, p => p.remainingPaise),
    followUps: db.followUps.filter(f => f.dueDate && f.dueDate >= db.today && f.dueDate <= week && !paymentSettled(db, f)),
    alerts: db.alerts.filter(a => ids.has(a.visit)),
    receiptPaise: sum(receipts, r => r.amountPaise), receiptCount: receipts.length,
    coverage: locationCoverage(db, visits)
  }
}

// ---------- evidence and human corrections (older seeded visits have neither) ----------
type Any = Record<string, any>
export function corrections(db: Snapshot, original: Any, final: Any): string[] {
  const out: string[] = []
  const shop = (id: string | null | undefined) => db.stores.find(s => s.id === id)
  const prod = (sku: string | null | undefined) => { const p = db.products.find(x => x.id === sku); return p ? p.name + ' · ' + p.pack : 'a product' }
  const o = original ?? {}
  if (o.customer && final.shop && o.customer.outletId !== final.shop) {
    const s = shop(final.shop)
    out.push(o.customer.outletId ? 'Customer changed by the representative to ' + (s ? s.name + ', ' + s.area : final.shop) + '.'
      : 'Customer chosen by the representative: ' + (s ? s.name + ', ' + s.area : final.shop) + '.')
  }
  const finalLines: Any[] = final.lines ?? []
  for (const [index,ord] of ((o.orders ?? []) as Any[]).entries()) {
    const request=final.requests?.find((r:Any)=>r.source===index)
    if(request) {
      out.push('“'+ord.name+'” recorded as '+(request.kind==='competitor'?'a competitor observation':'an unbooked request')+' · '+request.name+'.')
      continue
    }
    const line = finalLines.find(l => l.source===index || (l.source==null && l.sku === ord.skuId))
    if (ord.skuId && !line) out.push('Order line removed by the representative: ' + prod(ord.skuId) + '.')
    else if (line && ord.quantity !== null && line.qty !== ord.quantity) out.push('Quantity edited for ' + prod(line.sku) + ': AI ' + ord.quantity + ' → final ' + line.qty + '.')
    else if (!ord.skuId) out.push('Reviewed “' + ord.name + '” · ' + (line ? prod(line.sku) : 'line removed.'))
  }
  const known = new Set(((o.orders ?? []) as Any[]).map(x => x.skuId))
  for (const l of finalLines) if (l.source==null && !known.has(l.sku)) out.push('Order line added manually: ' + prod(l.sku) + ' × ' + l.qty + '.')
  const ai = ((o.commitments ?? []) as Any[]).filter(c => c.amount !== null)
  const fin: Any[] = final.promises ?? []
  ai.forEach((c, i) => {
    const f = fin[i]
    if (!f) out.push('Payment promise removed by the representative (' + inr(c.amount) + ').')
    else {
      if (f.amount !== c.amount) out.push('Promise amount edited: AI ' + inr(c.amount) + ' → final ' + inr(f.amount) + '.')
      if (f.date !== c.date) out.push('Promise date edited: AI ' + (c.date ? readableDate(c.date) : 'unresolved') + ' → final ' + (f.date ? readableDate(f.date) : 'none') + '.')
    }
  })
  if (fin.length > ai.length) out.push((fin.length - ai.length) + ' payment promise(s) added manually.')
  if ((o.declined ?? []).length > (final.declined ?? []).length) out.push('A declined item was removed by the representative.')
  return out
}

export function evidenceItems(original: Any, final: Any): { label: string; text: string }[] {
  const items: { label: string; text: string }[] = []
  const add = (label: string, text: unknown) => { if (typeof text === 'string' && text.trim()) items.push({ label, text }) }
  const o = original ?? {}
  add('Customer', o.customer?.evidence)
  for (const [index,x] of ((o.orders ?? []) as Any[]).entries()) {
    add('Earlier quantity ' + (x.previousQuantity ?? ''), x.previousEvidence)
    const excluded=final.requests?.some((r:Any)=>r.source===index) || final.removed?.includes(index)
    add((excluded?'Not booked · ':'Final order · ') + x.name, x.evidence)
  }
  if (final.outlet) add('Unverified balance',o.balanceEvidence)
  for (const x of (final.declined ?? []) as Any[]) add('Declined · ' + x.name, x.evidence)
  for (const x of (final.promises ?? []) as Any[]) add('Payment promise', x.evidence)
  for (const x of (final.followUps ?? []) as Any[]) add('Follow-up', x.evidence)
  for (const x of (final.alerts ?? []) as Any[]) add(x.kind === 'stock-out' ? 'Stock-out' : 'Competitor', x.evidence)
  return items
}
