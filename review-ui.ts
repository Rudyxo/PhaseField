// Editable visit review screen. Everything here is a draft: nothing is saved until Confirm & Update.
// The server re-validates every value and keeps its own copy of the original AI extraction.
import { icon as i } from './icons'
import { committedRupees, unitPaise, type Snapshot, type Store } from './model'
import type { DraftResult } from './draft-model'
import type { RawLocation } from './location'
import {
  CARTON, normUnit, qtyError, reviewErrors, totals, inr, inrPaise, paise, readableDate,
  storeCandidates, suggestProducts, duplicateOutlets, evidenceSpan, type ConfirmPayload, type OutletProposal, type RequestInput
} from './review'

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
let transcript = ''
let evSeq = 0

const CSS = `
.pf-review{display:grid;gap:14px}
.pf-review [hidden]{display:none!important}
.pf-review .pf-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(215px,100%),1fr));gap:10px;margin:10px 0}
.pf-review .pf-fields label{min-width:0;margin:0}
.pf-review .pf-check{display:flex;gap:8px;align-items:center;margin:8px 0}
.pf-review .pf-check input{min-height:0;width:18px;height:18px;flex:none}
.pf-review .pf-meta .btn{height:auto;min-height:40px;white-space:normal;text-align:left;padding:8px 12px}
.pf-review .pf-choice{margin-bottom:8px}
.pf-review .pf-choice input{margin-top:6px}
.pf-review .pf-req{border-left:3px solid #de9f2a}
.pf-review input,.pf-review select,.pf-review textarea{border:1px solid var(--border);border-radius:9px;padding:8px 10px;background:#fff;min-width:0;width:100%}
.pf-sec{border:1px solid var(--border);border-radius:14px;padding:14px;background:#fff}
.pf-sec>h3{margin-bottom:2px}
.pf-sec>sub{margin:0 0 6px}
.pf-row{border:1px solid var(--border);border-radius:12px;padding:10px;margin-top:8px;background:#fbfcff}
.pf-row.pf-edited{border-color:#e8a524;background:#fffaf0}
.pf-main{display:grid;grid-template-columns:minmax(0,1fr) 84px 104px 92px 32px;gap:8px;align-items:center}
.pf-grid{display:grid;grid-template-columns:1fr 1.4fr 110px 150px 32px;gap:8px;align-items:end}
.pf-grid>*,.pf-main>*,.pf-sec{min-width:0;max-width:100%}
.pf-review,.pf-review .pf-row{overflow-wrap:anywhere}
.pf-review textarea[data-f=detail]{resize:vertical;min-height:76px;white-space:pre-wrap;overflow-wrap:anywhere}
dialog:has(.pf-review){width:min(820px,96vw);scroll-padding-block:72px 154px}
@media(min-width:701px){.pf-grid label:has([data-f=person]),.pf-grid label:has([data-f=action]){grid-column:span 2}.pf-grid label:has([data-f=action]){grid-column:span 3}.pf-grid label:has([data-f=amount]),.pf-grid label:has([data-f=date]){grid-column:span 2}}
.pf-grid label{display:grid;gap:3px;font-size:12px;color:var(--muted)}
.pf-amt{text-align:right}
.pf-x{width:30px;height:30px;border-radius:8px;border:1px solid var(--border);display:grid;place-items:center;font-size:18px;line-height:1;color:var(--muted);background:#fff}
.pf-x:hover{background:#fff1f0;color:#b42318}
.pf-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pf-chip{display:inline-flex;align-items:center;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;background:#ebf1ff;color:#2054e4;border:1px solid #c9d8ff}
button.pf-chip:hover{background:#dbe6ff}
.pf-chip.old{background:#fff4e0;color:#8a5a00;border-color:#f3d9a4}
.pf-chip.pf-manual{background:#f1f3f8;color:var(--muted);border-color:var(--border)}
.pf-excerpt{margin-top:6px;padding:8px 10px;border-left:3px solid var(--primary);background:#f4f7ff;border-radius:6px;font-size:13px}
.pf-excerpt mark{background:#fff0a8;padding:0 2px;border-radius:3px}
.pf-corr{margin-top:8px;font-size:15px}
.pf-corr .pf-old{text-decoration:line-through;color:#b4561b;font-weight:650}
.pf-corr .pf-new{color:#0e8a5f;font-weight:700}
.pf-flag,.pf-datenote,.pf-hint{font-size:12px;color:var(--muted);margin-top:6px}
.pf-hint button{border:1px solid var(--border);border-radius:8px;padding:2px 8px;margin:2px 4px 0 0;background:#fff;font-size:12px}
.pf-stores{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:8px;margin:8px 0}
.pf-store{display:grid;gap:2px;border:1px solid var(--border);border-radius:12px;padding:10px;background:#fff}
.pf-store small{color:var(--muted)}
.pf-store.pf-sel{border-color:var(--primary);background:#ebf1ff;box-shadow:0 0 0 2px #c9d8ff}
.pf-fin{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.pf-fin>div{border:1px solid var(--border);border-radius:12px;padding:10px;background:#fff}
.pf-fin b{font-size:18px}
.pf-fin small{display:block;color:var(--muted);font-size:12px}
.pf-errors{margin:0;padding-left:18px;color:#b42318;font-size:13px}
.pf-errors:empty{display:none}
.pf-bubble{background:#dcf8c6;border-radius:12px;padding:10px 12px;white-space:pre-wrap;max-width:440px;margin:8px 0}
.pf-excluded{color:var(--muted);text-decoration:line-through}
.pf-chip{min-height:32px}
.pf-excerpt{font-size:14px;line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap}
.pf-fielderr{font-size:13px;color:#b42318;font-weight:600;margin-top:6px;overflow-wrap:anywhere}
.pf-fielderr:empty{display:none}
.pf-fielderr:not(:empty)::before{content:"Fix this: ";font-weight:700}
.pf-prodname{font-size:13px;color:#344054;overflow-wrap:anywhere;margin-top:6px}
.pf-prodname:empty{display:none}
.pf-fin>div:nth-child(2){border-color:#2454e6;background:#f5f8ff}
.pf-corrbox{display:inline-grid;gap:1px;vertical-align:top;margin-right:4px}
.pf-corrbox+.pf-corrbox{margin-left:4px}
.pf-lab{display:block;font-size:11px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;color:var(--muted)}
.pf-bar{align-items:center;gap:10px 12px;flex-wrap:wrap;justify-content:flex-end;z-index:2;padding:12px 0 calc(12px + env(safe-area-inset-bottom))}
.pf-bar-sum{display:grid;gap:1px;min-width:0;margin-right:auto}
.pf-bar-sum sub{margin:0}
.pf-bar-sum b{font-size:20px}
.pf-bar-status{font-size:13px;font-weight:600}
.pf-bar-status.bad{color:#b42318}
.pf-bar-status.ok{color:#15803d}
@media(max-width:700px){
.pf-main{grid-template-columns:minmax(0,1fr) minmax(0,1.3fr) 44px}
.pf-main .pf-amt{grid-row:3;grid-column:1/3;text-align:left}
.pf-main>[data-rv=remove]{grid-column:-2}
[data-alert] .pf-main{grid-template-columns:1fr 44px!important}
[data-alert] textarea{grid-column:1/-1;grid-row:2}
.pf-main>[data-f=sku]{grid-column:1/-1}
.pf-grid{grid-template-columns:1fr}
.pf-grid label[style]{grid-column:1/-1!important}
.pf-grid .pf-x{justify-self:end}
.pf-fin{grid-template-columns:1fr}
.pf-x{width:44px;height:44px}
.pf-review input,.pf-review select,.pf-review textarea{min-height:44px;font-size:16px}
.pf-bar .btn{flex:1 1 40%}
.pf-bar-sum{flex:1 1 100%}
}
`
function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById('pf-review-css') || !document.head) return
  const el = document.createElement('style')
  el.id = 'pf-review-css'
  el.textContent = CSS
  document.head.appendChild(el)
}

function excerpt(ev: string) {
  const span = evidenceSpan(transcript, ev)
  if (!span) return '<span>Excerpt unavailable. Check the original transcript.</span>'
  const [at,end] = span
  const a = Math.max(0, at - 50), b = Math.min(transcript.length, end + 50)
  return (a > 0 ? '… ' : '') + esc(transcript.slice(a, at)) + '<mark>' + esc(transcript.slice(at, end)) + '</mark>' +
    esc(transcript.slice(end, b)) + (b < transcript.length ? ' …' : '')
}
// Evidence chips. A null/empty excerpt is shown as a manual entry: no excerpt is ever invented.
type Chip = [string | null | undefined, string, string?]
function chips(list: Chip[]) {
  const buttons: string[] = [], panels: string[] = []
  for (const [ev, label, kind] of list) {
    if (!ev) { buttons.push('<span class="pf-chip pf-manual">Manual entry · no transcript evidence</span>'); continue }
    const id = 'pf-ev-' + evSeq++
    buttons.push(`<button type="button" class="pf-chip ${kind ?? ''}" data-rv="chip" data-target="${id}" aria-expanded="false" aria-controls="${id}">${esc(label)}</button>`)
    panels.push(`<div class="pf-excerpt" id="${id}" hidden>${excerpt(ev)}</div>`)
  }
  return `<div class="pf-meta">${buttons.join('')}</div>${panels.join('')}`
}

type OrderIn = {
  skuId: string | null; name: string; quantity: number | null; unit: string | null
  previousQuantity: number | null; previousEvidence: string | null; evidence: string | null
}
function lineRow(o: OrderIn, db: Snapshot, source: number | null) {
  const manual=source===null
  const unit = o.unit ? (normUnit(o.unit) === CARTON ? CARTON : o.unit) : ''
  const unitOptions = [...(unit ? [] : ['']), CARTON, ...(unit && unit !== CARTON ? [unit] : [])]
  const hints = o.skuId ? [] : suggestProducts(o.name, db)
  const prod = (p: Snapshot['products'][number]) => `${esc(p.name)} · ${esc(p.pack || p.id)} · ${inrPaise(unitPaise(p))}/carton`
  const correction = o.previousQuantity !== null && o.quantity !== null
    ? `<div class="pf-corr"><span class="pf-corrbox"><span class="pf-lab">Superseded</span><span class="pf-old" aria-label="Superseded quantity ${o.previousQuantity}, not booked">${o.previousQuantity}</span></span> → <span class="pf-corrbox"><span class="pf-lab">Final · booked</span><span class="pf-new">${o.quantity} cartons</span></span>
        <small>The customer corrected this quantity. Only the final quantity is booked.</small></div>` : ''
  const chipList: Chip[] = manual ? [[null, '']]
    : o.previousQuantity !== null
      ? [[o.previousEvidence, 'Original: ' + o.previousQuantity, 'old'], [o.evidence, 'Final: ' + o.quantity]]
      : [[o.evidence, 'Evidence']]
  return `<div class="pf-row" data-line data-source="${source ?? ''}" ${manual ? 'data-manual="1"' : ''} data-ai-sku="${esc(o.skuId ?? '')}" data-ai-qty="${o.quantity ?? ''}" data-ai-unit="${esc(o.unit ?? '')}">
    ${!o.skuId ? `<div class="pf-choice">
      ${manual?'':`<strong>Heard “${esc(o.name)}”</strong><sub data-f="unresolved">${hints.length>1?'Check the product and pack. Choose a match or classify the request.':'Product not found in catalogue.'}</sub>`}
      <input data-filter="sku" aria-label="Search existing catalogue" placeholder="Search existing catalogue">
    </div>`:''}
    <div class="pf-main">
      <select data-f="sku" aria-label="Product"><option value="">Choose product…</option>
        ${db.products.map(p => `<option value="${p.id}" ${p.id === o.skuId ? 'selected' : ''}>${prod(p)}</option>`).join('')}</select>
      <input data-f="qty" type="number" step="1" min="1" max="999" inputmode="numeric" aria-label="Quantity in cartons" value="${o.quantity ?? ''}">
      <select data-f="unit" aria-label="Unit">${unitOptions.map(u => `<option value="${esc(u)}" ${u === unit ? 'selected' : ''}>${u ? esc(u) : 'Unit?'}</option>`).join('')}</select>
      <b class="pf-amt" data-f="amount">—</b>
      <button type="button" class="pf-x" data-rv="remove" aria-label="Remove order line">×</button>
    </div>${correction}
    <div class="pf-prodname" data-f="prodname"></div>
    <div class="pf-flag" data-f="flag"></div>
    <div class="pf-fielderr" data-f="err" role="alert"></div>
    ${hints.length ? `<div class="pf-hint">Possible matches: ${hints.map(p => `<button type="button" data-rv="pickSku" data-sku="${p.id}">${prod(p)}</button>`).join('')}</div>` : ''}
    ${!o.skuId ? `<div class="pf-meta">
      <button type="button" class="btn white" data-rv="unmapped">Record as unmapped request</button>
      <button type="button" class="btn white" data-rv="competitor">Competitor product</button></div>`:''}
    ${chips(chipList)}</div>`
}

function requestRow(r:RequestInput, original?:OrderIn) {
  return `<div class="pf-row pf-req" data-request data-source="${r.source ?? ''}">
    ${original?`<strong>Heard “${esc(original.name)}”</strong>`:''}
    <div class="pf-fields">
      <label>Classification<select data-f="kind"><option value="unmapped">Unmapped product</option>
        <option value="competitor" ${r.kind==='competitor'?'selected':''}>Competitor product</option></select></label>
      <label>Product name<input data-f="name" maxlength="300" required value="${esc(r.name)}"></label>
      <label>Requested quantity<input type="number" step="any" data-f="qty" value="${r.qty ?? ''}" placeholder="Unknown"></label>
      <label>Reported unit<input data-f="unit" maxlength="80" value="${esc(r.unit)}" placeholder="Unknown"></label>
      <label>Brand<input data-f="brand" maxlength="80" value="${esc(r.brand)}" placeholder="Optional"></label>
      <label>Rep notes<input data-f="notes" maxlength="300" value="${esc(r.notes)}" placeholder="Optional observation"></label>
    </div>
    ${chips([[original?.evidence,'Evidence']])}
    <div class="pf-meta">${original?'<button type="button" class="btn white" data-rv="restore">Review catalogue again</button>':''}
    <button type="button" class="btn white" data-rv="remove">Remove request</button></div>
  </div>`
}

function registration(d:DraftResult['draft'], rep:string) {
  const input=(field:string,label:string,limit:number,value='')=>`<label>${label}<input data-f="${field}" maxlength="${limit}" value="${esc(value)}"></label>`
  return `<button type="button" class="btn white" data-rv="register">Register new outlet</button>
    <div hidden id="pf-new" class="pf-row">
      <strong>New outlet · Pending verification</strong>
      <sub>Check the suggested name. Confirm &amp; Update will register the outlet for ${esc(rep)} with ₹0 outstanding. Required fields are marked *.</sub>
      <div class="pf-fields">
        ${input('name','Outlet name *',120,d.customer?.name ?? '')}${input('area','Locality *',80)}${input('city','City *',80)}
        ${input('contact','Contact person',80)}${input('phone','Phone number',24)}${input('address','Address',200)}${input('category','Outlet category',80)}
      </div>
      ${d.balanceEvidence?`<div class="pf-excerpt">Reported balance for manager review · ${esc(d.balanceEvidence)}</div>${chips([[d.balanceEvidence,'Balance evidence']])}`:''}
      ${input('balanceNote','Reported prior balance · unverified, for manager review only',300)}
      <label class="pf-check"><input data-f="gps" type="checkbox">I consent to using this visit’s device location as the outlet reference after verification. Capture it under Visit location below.</label>
      <div id="pf-duplicates" aria-live="polite"></div>
      <button type="button" class="btn white" data-rv="cancelNew">Cancel registration</button>
    </div>`
}

export function reviewMarkup(res: DraftResult, db: Snapshot, repId: string) {
  ensureStyle()
  const d = res.draft
  transcript = d.transcript
  const repName = (id: string) => db.reps.find(r => r.id === id)?.name ?? id
  const pre = d.customer?.outletId ?? ''
  const cands = d.customer ? storeCandidates(d.customer.name, db) : []
  const card = (s: Store) => `<button type="button" class="pf-store ${s.id === pre ? 'pf-sel' : ''}" data-rv="pickShop" data-id="${s.id}" aria-pressed="${s.id === pre}">
    <strong>${esc(s.name)}</strong><span>${esc(s.area)} · ${s.id}</span><small>Assigned to ${esc(repName(s.rep))} · ${inr(s.due)} outstanding</small></button>`
  const name = (o: { skuId: string | null; name: string }) => {
    const p = db.products.find(x => x.id === o.skuId)
    return p ? `${esc(p.name)} · ${esc(p.pack)} <small>${p.id}</small>` : esc(o.name) + ' · product not identified'
  }
  const promises = d.commitments.filter(c => c.amount !== null)
  const followUps = [
    ...d.nextActions.map(a => ({ detail: a.detail, dateText: a.dateText, date: a.date ?? null, evidence: a.evidence })),
    ...d.commitments.filter(c => c.amount === null).map(c => ({ detail: (c.person ? c.person + ': ' : '') + c.action, dateText: c.dateText, date: c.date, evidence: c.evidence }))
  ]
  const alerts = [
    ...d.competitorSignals.map(s => ({ kind: 'competitor', detail: s.detail, evidence: s.evidence })),
    ...d.stockOuts.map(s => {
      const p = db.products.find(x => x.id === s.skuId)
      return { kind: 'stock-out', detail: 'Stock-out on ' + (p ? p.name + ' · ' + p.pack : s.name), evidence: s.evidence }
    })
  ]
  const dateRow = (kind: 'promise' | 'followup', x: { dateText: string | null; date: string | null; evidence: string }, inner: string) =>
    `<div class="pf-row" data-${kind} data-datetext="${esc(x.dateText ?? '')}" data-ai-date="${x.date ?? ''}" data-ev="${esc(x.evidence)}">
      <div class="pf-grid">${inner}<button type="button" class="pf-x" data-rv="remove" aria-label="Remove">×</button></div>
      <div class="pf-datenote" data-f="datenote"></div><div class="pf-fielderr" data-f="err" role="alert"></div>${chips([[x.evidence, 'Evidence']])}</div>`
  const dateInput = (v: string | null) => `<label>Date (IST)<input data-f="date" type="date" min="${db.today}" value="${v ?? ''}"></label>`
  const sourceLabel = res.source === 'sample' ? 'Sample replay · No API call' : 'Live Gemini · ' + (res.source === 'text' ? 'Text' : 'Audio')

  return `<div class="pf-review" id="pf-review">
    <div class="draft-meta"><span class="tag ${res.source === 'sample' ? 'amber' : 'mint'}">${sourceLabel}</span>
      <span>Logged by <strong>${esc(repName(repId))}</strong> · Nothing is saved until you confirm</span></div>

    <section class="pf-sec"><h3>Customer</h3>
      <sub>${d.customer ? 'Heard “' + esc(d.customer.evidence) + '”' : 'No customer was identified. Select one below.'}</sub>
      ${!pre && cands.length>1 ? '<strong>Choose the outlet by locality before confirming.</strong>' : ''}
      ${!pre && !cands.length ? '<strong>Outlet not found in your customer database.</strong>' : ''}
      ${d.customer ? chips([[d.customer.evidence, 'Evidence']]) : ''}
      ${cands.length ? `<div class="pf-stores">${cands.map(card).join('')}</div>` : ''}
      <label>Search existing outlets<input data-filter="shop" placeholder="Name, locality or outlet ID"></label>
      <label>${cands.length ? 'Or choose another store' : 'Store'}<select id="pf-shop"><option value="">Select store…</option>
        ${db.stores.map(s => `<option value="${s.id}" ${s.id === pre ? 'selected' : ''}>${esc(s.name)} · ${esc(s.area)} · ${s.id}</option>`).join('')}</select></label>
      ${!pre && cands.length<2 ? registration(d,repName(repId)) : ''}
      <div class="pf-flag" id="pf-shop-note"></div><div class="pf-fielderr" id="pf-shop-err" role="alert"></div></section>

    <section class="pf-sec"><h3>Money · three separate things</h3><div class="pf-fin" id="pf-fin"></div>
      <sub>Server recalculates every total from database prices when you confirm. Promises are not payments.</sub></section>

    <section class="pf-sec"><h3>Order lines</h3><sub>Prices come from the catalogue. Quantities are in cartons. A visit may have no order.</sub>
      <div id="pf-lines">${d.orders.map((o,index) => lineRow(o, db,index)).join('')}</div>
      <button type="button" class="btn white" data-rv="addLine" style="margin-top:8px">${i('plus')}Add order line</button></section>

    <section class="pf-sec"><h3>Product requests · excluded from booked value</h3>
      <sub>Internal only. The manager can review demand and reported competitor observations. No price, balance change or customer message.</sub>
      <div id="pf-requests"></div><button type="button" class="btn white" data-rv="addRequest">Add unbooked request</button>
    </section>
    ${d.declined.length ? `<section class="pf-sec"><h3>Declined · not ordered</h3><sub>Excluded from the order and never saved as order lines.</sub>
      ${d.declined.map(o => `<div class="pf-row" data-declined data-sku="${esc(o.skuId ?? '')}" data-name="${esc(o.name)}" data-ev="${esc(o.evidence)}">
        <strong class="pf-excluded">${name(o)}</strong>${chips([[o.evidence, 'Evidence']])}</div>`).join('')}</section>` : ''}

    <section class="pf-sec"><h3>Payment promises · not received</h3>
      ${promises.map(c => dateRow('promise', c, `<label>Who<input data-f="person" maxlength="80" value="${esc(c.person ?? '')}"></label>
        <label>Action<input data-f="action" maxlength="200" value="${esc(c.action)}"></label>
        <label>Amount (₹)<input data-f="amount" type="number" step="1" min="1" inputmode="numeric" value="${c.amount ?? ''}"></label>${dateInput(c.date)}`)).join('') || '<sub>No payment promise.</sub>'}</section>

    <section class="pf-sec"><h3>Follow-ups</h3>
      ${followUps.map(f => dateRow('followup', f, `<label style="grid-column:span 3">Follow-up<input data-f="detail" maxlength="200" value="${esc(f.detail)}"></label>${dateInput(f.date)}`)).join('') || '<sub>No follow-up.</sub>'}</section>

    <section class="pf-sec"><h3>Manager alerts · internal</h3><sub>Never included in the customer message.</sub>
      ${alerts.map(a => `<div class="pf-row" data-alert data-kind="${a.kind}" data-ev="${esc(a.evidence)}">
        <div class="pf-main" style="grid-template-columns:90px 1fr 32px"><span class="tag amber">${a.kind}</span>
        <textarea data-f="detail" maxlength="200" rows="3" aria-label="Alert">${esc(a.detail)}</textarea>
        <button type="button" class="pf-x" data-rv="remove" aria-label="Remove alert">×</button></div>${chips([[a.evidence, 'Evidence']])}</div>`).join('') || '<sub>No alerts.</sub>'}</section>

    <section class="pf-sec"><h3>Visit location · optional</h3>
      <sub>Why: to record whether this device was near the registered outlet. Your browser asks for permission only when you press the first button. Location is read once, never tracked in the background, and is not sent to Gemini or included in the WhatsApp message. Being near an outlet does not prove a meeting took place. You can skip it.</sub>
      <div class="form-actions" style="justify-content:flex-start;margin-top:8px;flex-wrap:wrap;position:static">
        <button type="button" class="btn white" data-rv="locDevice">Use my device location</button>
        <button type="button" class="btn white" data-rv="locSample">Use sample coordinates (demo)</button>
        <button type="button" class="btn white" data-rv="locClear">Skip location</button></div>
      <div class="pf-flag" id="pf-loc" role="status">No location will be saved. The visit can still be confirmed.</div></section>

    <section class="pf-sec"><h3>Visit notes</h3><textarea id="pf-notes" rows="3" maxlength="500">${esc(d.discussion)}</textarea>
      <details><summary>Original ${res.source === 'text' ? 'note' : 'transcript'} (unchanged)</summary><p>${esc(d.transcript)}</p></details></section>

    ${d.questions.length ? `<div class="questions"><strong>Needs clarification</strong>${d.questions.map(q => `<div>${esc(q)}</div>`).join('')}</div>` : ''}
    <ul class="pf-errors" id="pf-errors" role="alert"></ul>
    <div id="pf-server" role="alert" class="pf-errors" style="list-style:none;padding:0"></div>
    <div class="form-actions pf-bar"><div class="pf-bar-sum"><sub>Final booked value</sub><b id="pf-bar-total">—</b><span class="pf-bar-status" id="pf-bar-status" role="status"></span></div>
      ${res.source === 'sample' ? '' : `<button type="button" class="btn white" data-note="text">${i('edit')}Edit as text</button>`}
      <button type="button" class="btn white" data-note="discard">${i('x')}Discard draft</button>
      <button type="button" class="btn primary" id="pf-confirm" data-rv="confirm">${i('check')}Confirm &amp; Update</button></div>
  </div>`
}

type Done = { newOutlet?:boolean; requestCount?:number; location?: { status: string; reason: string; source: string | null }; replayed: boolean; storeName: string; orderPaise: number; promisePaise: number; outstandingRupees: number; lineCount: number; declinedCount: number; whatsapp: string }
function successMarkup(r: Done) {
  return `<div class="pf-review"><div><span class="tag mint">${r.replayed ? 'Already confirmed · original result' : 'Saved'}</span></div>
    <h3>${esc(r.storeName)}</h3>
    ${r.newOutlet?'<span class="tag amber">New outlet · Pending verification</span>':''}
    ${r.requestCount?`<p>${r.requestCount} product request(s) or observations saved for the manager. Excluded from sales.</p>`:''}
    <div class="pf-fin"><div><sub>New order</sub><b>${inrPaise(r.orderPaise)}</b><small>${r.lineCount} line(s) booked</small></div>
      <div><sub>Promised, not received</sub><b>${inrPaise(r.promisePaise)}</b></div>
      <div><sub>Outstanding (unchanged)</sub><b>${inr(r.outstandingRupees)}</b></div></div>
    <p>${r.declinedCount} declined item(s) recorded without booking.</p>
    ${r.location ? `<p class="pf-flag">Location: ${esc(r.location.reason)} Location near an outlet does not prove a meeting took place.</p>` : ''}
    <section class="pf-sec"><h3>WhatsApp draft</h3>
      <sub>Fictional customer · Edit and copy only. Sending is disabled.</sub>
      <details><summary>Preview message</summary><div class="pf-bubble" id="pf-wa-preview">${esc(r.whatsapp)}</div></details>
      <textarea id="pf-wa" rows="9" aria-label="Editable WhatsApp message">${esc(r.whatsapp)}</textarea>
      <div class="form-actions"><span id="pf-copied" role="status"></span>
        <button type="button" class="btn white" data-rv="copy">Copy message</button>
        <button type="button" class="btn primary" data-do="close">Done</button></div></section></div>`
}

let active: AbortController | undefined
export function bindReview(dialog: HTMLDialogElement, res: DraftResult, db: Snapshot, repId: string, outer: AbortSignal,
    show: (title: string, html: string) => void) {
  // Only one review is ever live: a newer draft detaches the previous one so a stale draft id can never be confirmed.
  active?.abort()
  const ctl = new AbortController()
  active = ctl
  const signal = ctl.signal
  outer.addEventListener('abort', () => ctl.abort(), { once: true })
  let busy = false
  const root = () => dialog.querySelector<HTMLElement>('#pf-review')
  const q = <T extends HTMLElement>(sel: string) => dialog.querySelector<T>(sel)!
  const all = (sel: string) => Array.from(dialog.querySelectorAll<HTMLElement>(sel))
  const field = (row: HTMLElement, f: string) => row.querySelector<HTMLInputElement>('[data-f="' + f + '"]')!
  const num = (v: string) => v === '' ? null : Number(v)
  const removed = new Set<number>()
  const proposal=dialog.querySelector<HTMLElement>('#pf-new')
  const currentShop=q<HTMLSelectElement>('#pf-shop')
  const newButton=dialog.querySelector<HTMLButtonElement>('[data-rv="register"]')
  const chooseShop=(id:string)=>{
    if(proposal) proposal.hidden=true
    if(newButton) newButton.hidden=false
    currentShop.value=id
    q<HTMLInputElement>('[data-filter="shop"]').value=''
    for (const option of currentShop.options) option.hidden=false
    recalc()
  }
  function collectOutlet():OutletProposal|undefined {
    if(!proposal || proposal.hidden) return
    const val=(f:string)=>field(proposal,f).value.trim()
    return {name:val('name'),area:val('area'),city:val('city'),contact:val('contact'),phone:val('phone'),
      address:val('address'),category:val('category'),balanceNote:val('balanceNote'),useGPS:field(proposal,'gps').checked,
      reviewed:all('[data-reviewed]:checked').map(el=>el.dataset.reviewed!)}
  }
  let duplicateKey=''
  function showDuplicates(o:OutletProposal) {
    const matches=duplicateOutlets(o,db)
    const key=JSON.stringify([o.name,o.area,o.phone,matches.map(m=>m.store.id)])
    if (key===duplicateKey) return
    duplicateKey=key
    q('#pf-duplicates').innerHTML=matches.map(({store:s,blocked,reason})=>`<div class="pf-excerpt">
      <strong>Possible duplicate · ${reason}</strong><br>
      <button type="button" class="link" data-rv="pickShop" data-id="${s.id}">Use ${esc(s.name)} · ${esc(s.area)} · ${s.id}</button>
      ${blocked?'':`<label class="pf-check"><input type="checkbox" data-reviewed="${s.id}">I checked this is a different outlet</label>`}
    </div>`).join('')
  }

  // Location is only ever read after an explicit button press. The server classifies it; nothing here decides near or far.
  let locMode: 'none' | 'device' | 'sample' = 'none'
  let locationRequest = 0
  let device: RawLocation | null = null
  const note = (msg: string) => { const el = dialog.querySelector('#pf-loc'); if (el) el.textContent = msg }
  function currentLocation(): RawLocation | null {
    if (locMode === 'device') return device
    if (locMode !== 'sample') return null
    const s = db.stores.find(x => x.id === q<HTMLSelectElement>('#pf-shop').value)
    return s && Number.isFinite(s.lat) && Number.isFinite(s.lng) ? { lat: s.lat + 0.0004, lng: s.lng, accuracy: 15, capturedAt: Date.now(), source: 'sample' } : null
  }

  function collect(): ConfirmPayload {
    return {
      draftId: res.draftId ?? '', revision: db.revision, rep: repId, shop: q<HTMLSelectElement>('#pf-shop').value,
      notes: q<HTMLTextAreaElement>('#pf-notes').value.trim(),
      outlet:collectOutlet(),removed:[...removed],
      requests:all('[data-request]').map(r=>({source:num(r.dataset.source!),kind:field(r,'kind').value as RequestInput['kind'],
        name:field(r,'name').value.trim(),qty:num(field(r,'qty').value),unit:field(r,'unit').value,brand:field(r,'brand').value,notes:field(r,'notes').value})),
      lines: all('[data-line]').map(r => ({ source:num(r.dataset.source!),sku: field(r, 'sku').value, qty: num(field(r, 'qty').value), unit: field(r, 'unit').value })),
      declined: all('[data-declined]').map(r => ({ sku: r.dataset.sku || null, name: r.dataset.name || '', evidence: r.dataset.ev || '' })),
      promises: all('[data-promise]').map(r => ({ person: field(r, 'person').value, action: field(r, 'action').value, amount: num(field(r, 'amount').value),
        date: field(r, 'date').value || null, dateText: r.dataset.datetext || '', evidence: r.dataset.ev || '' })),
      followUps: all('[data-followup]').map(r => ({ detail: field(r, 'detail').value, date: field(r, 'date').value || null,
        dateText: r.dataset.datetext || '', evidence: r.dataset.ev || '' })),
      alerts: all('[data-alert]').map(r => ({ kind: r.dataset.kind as 'competitor' | 'stock-out', detail: field(r, 'detail').value, evidence: r.dataset.ev || '' })),
      location: currentLocation()
    }
  }

  function recalc() {
    if (!root()) return
    const proposed=collectOutlet()
    if(proposed) showDuplicates(proposed)
    const p = collect()
    const shop = db.stores.find(s => s.id === p.shop)
    for (const r of all('[data-line]')) {
      const prod = db.products.find(x => x.id === field(r, 'sku').value)
      const qv = field(r, 'qty').value
      const qty = num(qv)
      const finalQty = r.querySelector<HTMLElement>('.pf-corr .pf-new')
      if (finalQty) finalQty.textContent = qtyError(qty) === null && normUnit(field(r,'unit').value) === CARTON ? qty + ' cartons' : 'Check line'
      r.querySelector('[data-f="amount"]')!.textContent = prod && normUnit(field(r,'unit').value)===CARTON && qtyError(qty) === null ? inrPaise((qty as number) * unitPaise(prod)) : '—'
      const unresolved=r.querySelector<HTMLElement>('[data-f="unresolved"]')
      if(unresolved) unresolved.hidden=!!prod
      const aiSku = r.dataset.aiSku || '', aiQty = r.dataset.aiQty || '', aiUnit = r.dataset.aiUnit || ''
      const edited = !r.dataset.manual && (aiSku !== field(r, 'sku').value || aiQty !== qv || normUnit(aiUnit) !== normUnit(field(r, 'unit').value))
      const ai = db.products.find(x => x.id === aiSku)
      r.querySelector('[data-f="prodname"]')!.textContent = prod ? 'Catalogue match · '+prod.name + ' · ' + (prod.pack || prod.id) + ' · ' + inrPaise(unitPaise(prod)) + ' per carton' : ''
      r.classList.toggle('pf-edited', edited)
      r.querySelector('[data-f="flag"]')!.textContent = r.dataset.manual ? 'Manual line · no AI value, no transcript evidence'
        : edited ? 'Edited by you · AI proposed ' + (ai ? ai.name + ' · ' + ai.pack : 'no product') + ' × ' + (aiQty || '?') + ' ' + (aiUnit || 'unit unclear')
        : 'As extracted by AI'
    }
    for (const r of all('[data-promise],[data-followup]')) {
      const date = field(r, 'date').value, ai = r.dataset.aiDate || '', said = r.dataset.datetext || ''
      const required = r.hasAttribute('data-promise')
      r.classList.toggle('pf-edited', date !== ai)
      r.querySelector('[data-f="datenote"]')!.textContent = (said ? 'Spoken: “' + said + '” · ' : 'No date spoken · ') +
        (date ? (date === ai ? 'resolved to ' + readableDate(date) + ' (IST)' : 'set by you: ' + readableDate(date))
               : 'unresolved. Pick a date' + (required ? ' (required).' : ' (optional).'))
    }
    for (const c of all('.pf-store')) {
      const on = c.dataset.id === p.shop
      c.classList.toggle('pf-sel', on)
      c.setAttribute('aria-pressed', String(on))
    }
    q('#pf-shop-note').textContent = shop
      ? (shop.verification==='pending'?'Pending verification · ':'Existing outlet · ') + (shop.rep === repId ? 'Assigned to you.' : 'Assigned to ' + (db.reps.find(r => r.id === shop.rep)?.name ?? shop.rep) +
        '. The visit is recorded under ' + (db.reps.find(r => r.id === repId)?.name ?? repId) + ', who logged it.')
      : ''
    const t = totals(p, db)
    const already = shop ? committedRupees(db, shop.id) : 0
    const available = shop ? paise(shop.due - already) - t.promisePaise : 0
    q('#pf-fin').innerHTML = `<div><sub>Existing outstanding</sub><b>${shop ? inr(shop.due) : p.outlet?'₹0':'—'}</b>
      <small>Unchanged by this visit${already ? ' · ' + inr(already) + ' promised earlier' : ''}</small></div>
      <div><sub>New order</sub><b>${inrPaise(t.orderPaise)}</b><small>${p.lines.length} line(s) · ${p.requests?.length} unbooked request(s) · declined items excluded</small></div>
      <div><sub>New promises</sub><b>${inrPaise(t.promisePaise)}</b><small>Promised, not received${shop && available>=0 ? ' · '+inrPaise(available)+' uncommitted' : ''}</small></div>`
    const errs = reviewErrors(p, db)
    if (!p.draftId) errs.unshift('This draft has no identifier. Create the draft again.')
    q('#pf-errors').innerHTML = errs.map(e => '<li>' + esc(e) + '</li>').join('')
    // Show each message beside the field it belongs to. The summary list above stays for screen readers.
    const place = (rows: HTMLElement[], prefix: string) => rows.forEach((r, n) => {
      const lead = prefix + (n + 1) + ': '
      const slot = r.querySelector('[data-f="err"]')
      if (slot) slot.textContent = errs.filter(e => e.startsWith(lead)).map(e => e.slice(lead.length)).join(' ')
    })
    place(all('[data-line]'), 'Order line ')
    place(all('[data-promise]'), 'Payment promise ')
    place(all('[data-followup]'), 'Follow-up ')
    q('#pf-shop-err').textContent = errs.filter(e => /^(Select the customer|The selected store|Enter outlet|Possible duplicate|Review the possible|Enter a valid phone|A new outlet|Capture device)/.test(e)).join(' ')
    const btn = q<HTMLButtonElement>('#pf-confirm')
    btn.disabled = busy || errs.length > 0
    btn.innerHTML = i('check') + (busy ? 'Saving…' : 'Confirm &amp; Update')
    q('#pf-bar-total').textContent = inrPaise(t.orderPaise) + (p.lines.length ? '' : ' · no order') + (p.requests?.length ? ' · '+p.requests.length+' unbooked' : '')
    const status = q('#pf-bar-status')
    status.textContent = busy ? 'Saving. Please wait.' : errs.length ? errs.length + ' issue' + (errs.length === 1 ? '' : 's') + ' to fix before confirming' : 'Ready to confirm'
    status.className = 'pf-bar-status ' + (busy ? '' : errs.length ? 'bad' : 'ok')
  }

  async function confirm() {
    if (busy || !root()) return
    const p = collect()
    if (reviewErrors(p, db).length || !p.draftId) return recalc()
    busy = true
    q('#pf-server').textContent = ''
    recalc()
    try {
      // The same draft id is sent on every retry, so a repeat can never create a second visit.
      const r = await fetch('/api/visits/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p), signal })
      const data = await r.json().catch(() => null)
      if (!r.ok) throw new Error(data?.error || 'Could not confirm this visit. Nothing was saved.')
      busy = false
      show('Visit confirmed', successMarkup(data.result))
    } catch (err) {
      busy = false
      if (signal.aborted || !root()) return
      q('#pf-server').textContent = err instanceof TypeError
        ? 'Could not reach PhaseField. You can press Confirm again. The same draft id makes a retry safe.'
        : (err as Error).message
      recalc()
    }
  }

  dialog.addEventListener('click', async e => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-rv]')
    if (!btn) return
    switch (btn.dataset.rv) {
      case 'chip': {
        const panel = dialog.querySelector<HTMLElement>('#' + btn.dataset.target)
        if (panel) { panel.hidden = !panel.hidden; btn.setAttribute('aria-expanded', String(!panel.hidden)) }
        break
      }
      case 'pickShop': chooseShop(btn.dataset.id || ''); break
      case 'register':
        if(proposal){
          currentShop.value=''
          proposal.hidden=false
          btn.hidden=true
          field(proposal,'name').focus()
          recalc()
        }
        break
      case 'cancelNew': chooseShop(''); break
      case 'pickSku': {
        const row = btn.closest<HTMLElement>('[data-line]')
        if (row) { field(row, 'sku').value = btn.dataset.sku || ''; recalc() }
        break
      }
      case 'remove': {
        const row=btn.closest<HTMLElement>('.pf-row')
        if(row?.dataset.source) removed.add(Number(row.dataset.source))
        row?.remove()
        recalc()
        break
      }
      case 'addRequest':
      case 'unmapped':
      case 'competitor': {
        const row=btn.closest<HTMLElement>('[data-line]')
        const source=row?num(row.dataset.source!):null
        const original=source===null?undefined:res.draft.orders[source]
        const html=requestRow({source,kind:btn.dataset.rv==='competitor'?'competitor':'unmapped',
          name:original?.name ?? '',brand:'',notes:'',qty:row?num(field(row,'qty').value):null,
          unit:original && row && normUnit(original.unit)===field(row,'unit').value ? original.unit ?? '' : row && original ? field(row,'unit').value : ''},original)
        q('#pf-requests').insertAdjacentHTML('beforeend',html)
        row?.remove()
        recalc()
        q('#pf-requests .pf-row:last-child [data-f=name]').focus()
        break
      }
      case 'restore': {
        const r=btn.closest<HTMLElement>('[data-request]')!
        const index=Number(r.dataset.source)
        q('#pf-lines').insertAdjacentHTML('beforeend',lineRow(res.draft.orders[index],db,index))
        r.remove()
        recalc()
        q('#pf-lines .pf-row:last-child [data-f=sku]').focus()
        break
      }
      case 'addLine':
        q('#pf-lines').insertAdjacentHTML('beforeend', lineRow({ skuId: null, name: '', quantity: null, unit: CARTON,
          previousQuantity: null, previousEvidence: null, evidence: null }, db, null))
        recalc()
        break
      case 'locDevice': {
        const request = ++locationRequest
        locMode = 'none'
        device = null
        if (!navigator.geolocation) { locMode = 'none'; note('Location is not available in this browser. You can confirm the visit without it.'); break }
        note('Waiting for your browser\u2019s location permission…')
        navigator.geolocation.getCurrentPosition(pos => {
          if (request !== locationRequest || signal.aborted || !root()) return
          device = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy, capturedAt: pos.timestamp || Date.now(), source: 'device' }
          locMode = 'device'
          recalc()
          note('Device location captured (±' + Math.round(pos.coords.accuracy) + ' m). The server compares it with the outlet when you confirm. It must be under 5 minutes old and within 100 m accuracy, otherwise it is recorded as Unknown.')
        }, () => {
          if (request !== locationRequest || signal.aborted || !root()) return
          device = null; locMode = 'none'
          note('Location permission was denied or the location is unavailable. You can still confirm the visit. It will be recorded as Unknown.')
        }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })
        break
      }
      case 'locSample':
        locationRequest++
        if (!db.stores.some(s=>s.id===currentShop.value && Number.isFinite(s.lat))) { note('Sample coordinates are available for seeded outlets only.'); break }
        locMode = 'sample'
        recalc()
        note('Sample coordinates (fictional, not device GPS) will be saved and labelled as sample data.')
        break
      case 'locClear': locationRequest++; locMode = 'none'; device = null; if(proposal) field(proposal,'gps').checked=false; recalc(); note('No location will be saved. The visit can still be confirmed.'); break
      case 'confirm': await confirm(); break
      case 'copy': {
        const box = dialog.querySelector<HTMLTextAreaElement>('#pf-wa')
        if (!box) break
        let ok = false
        try { await navigator.clipboard.writeText(box.value); ok = true } catch { box.select(); try { ok = document.execCommand('copy') } catch { ok = false } }
        if (!signal.aborted) q('#pf-copied').textContent = ok ? 'Copied to clipboard.' : 'Copy failed. Select the text and copy it manually.'
        break
      }
    }
  }, { signal })
  dialog.addEventListener('input', e => {
    const el = e.target as HTMLInputElement
    if(el.id==='pf-shop' && el.value) { chooseShop(el.value); return }
    if(el.dataset.filter){
      const select=el.dataset.filter==='shop'?currentShop:el.closest('[data-line]')!.querySelector<HTMLSelectElement>('select[data-f=sku]')!
      const term=el.value.trim().toLowerCase()
      select.value=''
      for(const option of select.options) option.hidden=!!option.value && !(option.text+' '+option.value).toLowerCase().includes(term)
    }
    if (el.closest('#pf-review')) recalc()
    if (el.id === 'pf-wa') q('#pf-wa-preview').textContent = (el as HTMLTextAreaElement).value
  }, { signal })
  recalc()
}
