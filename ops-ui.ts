// Step 04 views: action queue, market intelligence, location coverage, pre-visit brief, customer timeline and
// the demo-only receipt form. Pure HTML builders over the shared snapshot. Nothing here keeps its own state.
import { icon as i } from './icons'
import { dayStart, istDate, type LocationView, type PromiseView, type Snapshot, type Visit } from './model'
import { inr, inrPaise, readableDate } from './review'
import { actionQueue, corrections, evidenceItems, locationCoverage, locationFor, paymentSettled, preVisitBrief, RULES } from './insight'

const esc = (s: unknown) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + ' IST'
const day = (ms: number) => readableDate(istDate(ms))
const repName = (db: Snapshot, id: string) => db.reps.find(r => r.id === id)?.name ?? id
const shopLabel = (db: Snapshot, id: string) => { const s = db.stores.find(x => x.id === id); return s ? s.name + ' · ' + s.area : id }
const empty = (text: string) => `<div class="empty">${i('list', 24)}${esc(text)}</div>`
const badge = (name: string, color: string) => `<span class="badge ${color}">${i(name, 20)}</span>`
const promiseTag = (s: string) => `<span class="tag ${s === 'fulfilled' ? 'mint' : s === 'overdue' ? 'rose' : s === 'partially fulfilled' ? 'sky' : 'amber'}">${esc(s)}</span>`
const locTag = (l: LocationView) => l.source === 'sample'
  ? `<span class="tag sky">Sample data (demo) · ${l.status}</span>`
  : `<span class="tag ${l.status === 'near' ? 'mint' : l.status === 'outside' ? 'amber' : ''}">${l.status === 'near' ? 'Near outlet' : l.status === 'outside' ? 'Outside radius' : 'Unknown'}</span>`

const CSS = `
.pf-q{border-bottom:1px solid var(--border)}
.pf-q:last-child{border-bottom:0}
.pf-q .flex sub{display:block}
.pf-next{color:var(--ink);font-weight:600}
.pf-issues{margin:0 0 10px 58px;padding-left:16px;font-size:13px;color:var(--muted)}
.pf-issues li{margin:2px 0}
.pf-issues .link{padding:0;font-weight:600}
.pf-brief{border:1px solid #c9d8ff;background:#f4f7ff;border-radius:14px;padding:12px 14px;margin:10px 0}
.pf-brief ul{margin:6px 0;padding-left:18px}
.pf-brief li{margin:3px 0}
.pf-offline{position:sticky;top:0;z-index:30;background:#fff1f0;color:#b42318;border-bottom:1px solid #f3c7c2;padding:8px 16px;text-align:center;font-size:13px}
.pf-cov{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:0 16px 8px}
.pf-cov>div{border:1px solid var(--border);border-radius:12px;padding:10px;background:#fff}
.pf-cov b{font-size:20px;display:block}
.pf-cov small{color:var(--muted)}
.pf-pad{padding:0 16px 12px}
.pf-check{display:flex;gap:8px;align-items:flex-start;margin:10px 0}
.pf-check input{width:auto;margin-top:3px}
.pf-evidence q{display:block;margin:4px 0;padding:6px 10px;border-left:3px solid var(--primary);background:#f4f7ff;border-radius:6px;quotes:none}
.pf-focus{border:2px solid var(--primary);border-radius:14px;padding:10px 12px;margin:10px 0}
@media(max-width:700px){.pf-cov{grid-template-columns:1fr 1fr}.pf-issues{margin-left:16px}}
`
export function ensureOpsStyle() {
  if (typeof document === 'undefined' || !document.head || !document.getElementById || document.getElementById('pf-ops-css')) return
  const el = document.createElement('style')
  el.id = 'pf-ops-css'
  el.textContent = CSS
  document.head.appendChild(el)
}

// ---------- manager ----------
export function queueHtml(db: Snapshot, limit = 6) {
  const items = actionQueue(db)
  if (!items.length) return empty('Nothing needs attention right now.')
  // Priority is always spelled out in text. Colour only reinforces it.
  const pri = (w: number) => w >= 100 ? '<span class="pf-pri pri-critical">Critical</span>' : w >= 70 ? '<span class="pf-pri pri-high">High</span>'
    : w >= 45 ? '<span class="pf-pri pri-medium">Medium</span>' : '<span class="pf-pri pri-low">Low</span>'
  const source = (visit: string) => db.visits.find(v => v.id === visit)
  const fresh = (visit: string) => { const v = source(visit); return v && Date.now() - v.at < 10 * 60_000 ? '<span class="tag mint pf-new">New</span>' : '' }
  const meta = (it: (typeof items)[number]) => {
    const p = it.primary, v = source(it.visit)
    return (p.amountPaise ? `<b>${inrPaise(p.amountPaise)}</b>` : '') + `<span>Rep: ${esc(repName(db, it.rep))}</span>` +
      (p.dueDate ? `<span>Due ${readableDate(p.dueDate)}</span>` : '') + (v ? `<span>Source visit ${day(v.at)}</span>` : '')
  }
  const row = (it: (typeof items)[number], idx: number) => `<div class="pf-q">
    <button class="pf-qrow" data-do="focus" data-id="${esc(it.shop)}" data-visit="${esc(it.visit)}">
      <span class="pf-rank">${idx + 1}</span>
      <span class="pf-qmain"><strong>${esc(it.name)} · ${esc(it.area)}${fresh(it.visit)}</strong>
        <span class="pf-qreason">${pri(it.primary.weight)}${esc(it.primary.label)} · ${esc(it.primary.detail)}</span>
        <span class="pf-qnext">Next: ${esc(it.primary.next)}</span></span>
      <span class="pf-qmeta">${meta(it)}</span>${i('right', 16)}</button>
    ${it.issues.length > 1 ? `<ul class="pf-issues">${it.issues.slice(1).map(x => `<li><button class="link" data-do="focus" data-id="${esc(it.shop)}" data-visit="${esc(x.visit)}">${esc(x.label)}</button> · ${esc(x.detail)}</li>`).join('')}</ul>` : ''}</div>`
  const shown = items.slice(0, limit)
  return shown.map(row).join('') + (items.length > shown.length
    ? `<div class="pf-pad"><button class="link" data-do="alerts">+${items.length - shown.length} more customers · View all</button></div>` : '')
}
export const queueRules = () => `<details class="pf-pad"><summary>How this is ranked</summary><ul>${RULES.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>`

export function marketHtml(db: Snapshot, limit = 8) {
  const at = new Map(db.visits.map(v => [v.id, v.at]))
  const rows = [...db.alerts].sort((a, b) => (at.get(b.visit) ?? 0) - (at.get(a.visit) ?? 0)).slice(0, limit)
  if (!rows.length) return empty('No internal market observations yet.')
  return `<div class="pf-pad"><sub>Internal observations reported by field reps. They are not verified market-wide facts and are never sent to customers.</sub></div>` +
    rows.map(a => `<button class="row" data-do="focus" data-id="${esc(a.shop)}" data-visit="${esc(a.visit)}">
      ${badge(a.kind === 'stock-out' ? 'package' : 'flag', a.kind === 'stock-out' ? 'amber' : 'rose')}
      <span class="flex"><strong>${esc(a.detail)}</strong>
        <sub>${esc(shopLabel(db, a.shop))} · ${esc(repName(db, a.rep))} · ${day(at.get(a.visit) ?? 0)} · ${a.evidence ? 'Transcript evidence available' : 'Historical record · no transcript'}</sub>
        <sub class="pf-next">Next: ${a.kind === 'stock-out' ? 'confirm replenishment with the distributor.' : 'review the offer and decide whether a counter-scheme is needed.'} Reported by the rep, not independently verified.</sub></span>
      <span class="pf-pill ${a.kind === 'stock-out' ? 'amber' : 'rose'}">${a.kind === 'stock-out' ? 'Stock-out' : 'Competitor offer'}</span>${i('right', 16)}</button>`).join('')
}

export function coverageHtml(db: Snapshot, period: number) {
  const start = dayStart(db.today) - (period - 1) * 86400000
  const c = locationCoverage(db, db.visits.filter(v => v.at >= start))
  if (!c.near && !c.outside) return `<div class="pf-pad"><strong>No location data${c.sample ? ' from devices' : ''}</strong>
    <sub>${c.unknown} unknown · ${c.sample} sample · ${c.total} confirmed visits. A missing reading tells us nothing about attendance.</sub>
    <button class="btn white" data-do="coverage">Inspect classifications</button></div>`
  const pct = (n: number) => Math.round(100 * n / c.total) + '%'
  const cell = (label: string, n: number, note: string) => `<div><small>${label}</small><b>${n}</b><small>${pct(n)} of ${c.total} visits${note}</small></div>`
  return `<div class="pf-cov">${cell('Near outlet', c.near, '')}${cell('Outside radius', c.outside, '')}${cell('Unknown', c.unknown, '')}${cell('Sample data (demo)', c.sample, ' · not device GPS')}</div>
    <div class="pf-pad"><sub>Every confirmed visit counts, including those without location. Device location near an outlet does not prove a meeting took place.</sub>
    <div><button class="btn white" data-do="coverage">Inspect classifications</button></div></div>`
}
export function coverageDetailHtml(db: Snapshot, period: number) {
  const start = dayStart(db.today) - (period - 1) * 86400000
  const c = locationCoverage(db, db.visits.filter(v => v.at >= start))
  return `<p>Rule: near = within 250 m including reported accuracy; accuracy must be 100 m or better; readings older than 5 minutes are Unknown. Distances are computed on the server.</p>` +
    (c.rows.map(r => `<button class="row" data-do="focus" data-id="${esc(r.visit.shop)}" data-visit="${esc(r.visit.id)}"><span class="flex"><strong>${esc(shopLabel(db, r.visit.shop))}</strong>
      <sub>${when(r.visit.at)} · ${esc(repName(db, r.visit.rep))}</sub><sub>${esc(r.loc.reason)}</sub></span>${locTag(r.loc)}</button>`).join('') || empty('No visits in this period.'))
}

// ---------- customer ----------
export function briefHtml(db: Snapshot, shopId: string) {
  const b = preVisitBrief(db, shopId)
  if (!b) return ''
  const list = (xs: string[], none: string) => xs.length ? esc(xs.join('; ')) : none
  return `<section class="pf-brief"><h3>Pre-visit brief</h3>
    <div class="callout"><strong>Recommended next action</strong><p>${esc(b.next)}</p></div><ul>
    <li><strong>${esc(b.name)}</strong> · ${esc(b.area)} · assigned to ${esc(repName(db, b.assignedRep))}</li>
    <li>Last visit: ${b.last ? day(b.last.at) + ' by ' + esc(repName(db, b.last.rep)) + ' · ' + esc(b.last.outcome) : 'none yet'}</li>
    <li>Outstanding: <b>${inr(b.outstanding)}</b> (orders and promises are separate from this balance)</li>
    <li>Active promises: ${list(b.promises.map(p => inrPaise(p.remainingPaise) + ' by ' + readableDate(p.dueDate) + ' (' + p.status + ')'), 'none')}</li>
    <li>Previous orders: ${list(b.orders.map(o => day(o.at) + ' · ' + inr(o.total) + ' · ' + o.summary), 'none')}</li>
    <li>Pending follow-ups: ${list(b.followUps.map(f => f.detail + (f.dueDate ? ' (' + readableDate(f.dueDate) + ')' : '')), 'none')}</li>
    <li>Stock-outs reported: ${list(b.stockOuts.map(s => s.detail + ' · ' + day(s.at)), 'none')}</li>
    <li>Competitor offers reported: ${list(b.competitors.map(s => s.detail + ' · ' + day(s.at)), 'none')}</li></ul></section>`
}

function promiseCard(db: Snapshot, p: PromiseView) {
  const shop = db.stores.find(s => s.id === p.shop)
  return `<div class="callout"><strong>${inrPaise(p.amountPaise)} promised by ${readableDate(p.dueDate)}</strong> ${promiseTag(p.status)}
    <p>Received (demo receipts): ${inrPaise(p.receivedPaise)} · Remaining promised: ${inrPaise(p.remainingPaise)}${p.person ? ' · ' + esc(p.person) : ''}</p>
    ${p.receipts.map(r => `<sub>Demo receipt ${inrPaise(r.amountPaise)} · ${when(r.at)} · ${esc(r.by)}</sub>`).join('<br>')}
    <p>${shop ? 'Outstanding balance: ' + inr(shop.due) + '. A promise never reduces it.' : ''}</p>
    ${p.remainingPaise > 0 ? `<button class="btn white" data-do="receipt" data-id="${esc(p.id)}">Record demo receipt</button>` : ''}</div>`
}
export function promisesHtml(db: Snapshot, shopId: string, excludeVisit = '') {
  const list = db.promises.filter(p => p.shop === shopId && p.visit !== excludeVisit).sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  return list.length ? list.map(p => promiseCard(db, p)).join('') : '<p>No payment promises.</p>'
}

const outcomeOf = (v: Visit) => v.total ? 'Order booked · ' + inr(v.total) : v.promised ? 'Payment promise only · ' + inr(v.promised) : 'Visit without an order'

export function visitBodyHtml(db: Snapshot, v: Visit) {
  const s = db.stores.find(x => x.id === v.shop)
  const ai = db.ai.includes(v.id)
  const loc = locationFor(db, v.id)
  const lines = v.lines.map(l => {
    const p = db.products.find(x => x.id === l.sku)
    return `<div class="row"><div class="flex">${esc(p ? p.name + ' · ' + p.pack : l.sku)}<sub>${l.qty} × ${inr(l.price)} per carton</sub></div>${inr(l.qty * l.price)}</div>`
  }).join('')
  const promises = db.promises.filter(p => p.visit === v.id)
  const follow = db.followUps.filter(f => f.visit === v.id)
  const alerts = db.alerts.filter(a => a.visit === v.id)
  return `<div>
    <p>${esc(repName(db, v.rep))} (visiting rep) · ${when(v.at)}${s && s.rep !== v.rep ? ' · customer assigned to ' + esc(repName(db, s.rep)) : ''}</p>
    <p><span class="tag ${ai ? 'mint' : 'amber'}">${ai ? 'AI-assisted visit' : 'Historical or manual record'}</span> <strong>Outcome:</strong> ${esc(outcomeOf(v))}</p>
    <h3>Notes</h3><p>${esc(v.notes || 'No notes recorded.')}</p>
    <h3>Order</h3>${lines || '<p>No order placed.</p>'}${v.total ? `<div class="section-head"><strong>Booked value</strong><b>${inr(v.total)}</b></div>` : ''}
    ${db.requests.filter(r=>r.visit===v.id).map(r=>`<div class="callout"><strong>${r.status==='competitor'?'Reported competitor':'Unbooked product request'} · ${esc(r.name)}</strong>
      <sub>${esc([r.qty,r.unit,r.brand,r.status].filter(Boolean).join(' · '))} · Excluded from sales</sub>
      ${r.notes?`<p>${esc(r.notes)}</p>`:''}${r.evidence?`<q>${esc(r.evidence)}</q>`:''}</div>`).join('')}
    <h3>Payment promises</h3>${promises.length ? promises.map(p => promiseCard(db, p)).join('') : '<p>No payment promise.</p>'}
    <h3>Follow-ups</h3>${follow.length ? follow.map(f => `<p>${esc(f.detail)} · ${paymentSettled(db, f) ? 'Closed · promise fulfilled' : f.dueDate ? 'due ' + readableDate(f.dueDate) : 'no date set'}</p>`).join('') : '<p>None.</p>'}
    <h3>Internal alerts</h3>${alerts.length ? alerts.map(a => `<p><span class="tag ${a.kind === 'stock-out' ? 'amber' : 'rose'}">${a.kind}</span> ${esc(a.detail)}</p>`).join('') : '<p>None.</p>'}
    <h3>Visit location</h3><p>${locTag(loc)} ${esc(loc.reason)}</p><sub>Location near an outlet does not prove a meeting took place.</sub>
    <div class="pf-evidence" data-evidence="${esc(v.id)}"><sub>Loading source evidence…</sub></div></div>`
}

type Evidence = { ai: false } | { ai: true; source: string; transcript: string; original: Record<string, any>; final: Record<string, any> }
export function evidenceHtml(db: Snapshot, data: Evidence) {
  if (!data.ai) return `<div class="callout"><strong>No source evidence</strong><p>This is a seeded or manually logged record. It has no transcript or AI extraction, so none is shown.</p></div>`
  const name = (d: { skuId?: string | null; sku?: string | null; name: string }) => {
    const p = db.products.find(x => x.id === (d.skuId ?? d.sku)); return p ? p.name + ' · ' + p.pack : d.name
  }
  const declined = (data.final.declined ?? []) as { sku: string | null; name: string }[]
  const fixes = corrections(db, data.original, data.final)
  const items = evidenceItems(data.original, data.final)
  return `<h3>Source evidence · ${esc(data.source)} extraction</h3>
    ${declined.length ? `<p><strong>Declined, not booked:</strong> ${esc(declined.map(d => name(d)).join(', '))}</p>` : ''}
    <p><strong>Human corrections:</strong> ${fixes.length ? '' : 'none. The representative confirmed the AI draft as extracted.'}</p>
    ${fixes.length ? `<ul>${fixes.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    ${items.length ? items.map(x => `<sub>${esc(x.label)}</sub><q>${esc(x.text)}</q>`).join('') : ''}
    <details><summary>Original ${data.source === 'text' ? 'note' : 'transcript'} (unchanged)</summary><p>${esc(data.transcript)}</p></details>`
}
export async function loadEvidence(root: ParentNode, db: Snapshot, visit: string) {
  const slot = () => root.querySelector<HTMLElement>('[data-evidence="' + visit + '"]')
  if (!slot()) return
  try {
    const res = await fetch('/api/visits/' + encodeURIComponent(visit) + '/evidence')
    const data = await res.json()
    const el = slot()
    if (el) el.innerHTML = res.ok ? evidenceHtml(db, data) : '<sub>Evidence could not be loaded.</sub>'
  } catch { const el = slot(); if (el) el.innerHTML = '<sub>Evidence could not be loaded.</sub>' }
}

export function focusBox(db: Snapshot, visitId: string) {
  const v = db.visits.find(x => x.id === visitId)
  return v ? `<div class="pf-focus"><strong>Source visit · ${esc(day(v.at))}</strong>${visitBodyHtml(db, v)}</div>` : ''
}

// ---------- demo-only receipt ----------
export function receiptFormHtml(db: Snapshot, promiseId: string, receiptId: string) {
  const p = db.promises.find(x => x.id === promiseId)
  const s = p && db.stores.find(x => x.id === p.shop)
  if (!p || !s) return '<p>This payment promise no longer exists.</p>'
  const max = Math.min(Math.floor(p.remainingPaise / 100), s.due)
  return `<div class="callout"><span class="pf-state">Demo only · simulated</span> <strong>Demo-only simulated receipt</strong>
      <p>This records a simulated receipt entered by an authorized demo user. It is not a bank, UPI or payment-gateway verification and nothing is sent anywhere.</p></div>
    <p><strong>${esc(shopLabel(db, p.shop))}</strong></p>
    <div class="info"><div><sub>Promised</sub><b>${inrPaise(p.amountPaise)}</b></div><div><sub>Received (demo)</sub><b>${inrPaise(p.receivedPaise)}</b></div>
      <div><sub>Remaining</sub><b>${inrPaise(p.remainingPaise)}</b></div><div><sub>Status</sub>${promiseTag(p.status)}</div></div>
    <p>Outstanding balance now: <b>${inr(s.due)}</b>. Recording this receipt reduces the simulated balance once.</p>
    <form id="receiptForm" data-rid="${esc(receiptId)}" data-promise="${esc(p.id)}" data-remaining="${p.remainingPaise}" data-due="${s.due}">
      <label>Amount received (₹, whole rupees, up to ${inr(max)})<input id="rAmount" type="number" min="1" max="${max}" step="1" value="${max}"></label>
      <button type="button" class="btn white" data-do="rfull">Fill the full remaining ${inr(max)} (full receipt)</button>
      <p id="rPreview" role="status"></p>
      <label class="pf-check"><input type="checkbox" id="rConfirm"><span>I confirm this simulated receipt should be recorded.</span></label>
      <div id="rError" role="alert"></div>
      <div class="form-actions"><button type="button" class="btn white" data-do="close">Cancel</button>
        <button type="button" class="btn primary" id="rSave" data-do="receiptSave">${i('check')}Record demo receipt</button></div></form>`
}
