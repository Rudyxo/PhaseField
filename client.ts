import { DAY, committedRupees, dayStart, istDate, sum, unitPaise, type Snapshot, type Visit, type Store, type ProductRequest } from './model'
import { icon as i } from './icons'
import { captureBar, openNote } from './voice'
import { managerMetrics } from './insight'
import { inrPaise } from './review'
import { briefHtml, coverageDetailHtml, coverageHtml, ensureOpsStyle, focusBox, loadEvidence, marketHtml, promisesHtml,
  queueHtml, queueRules, receiptFormHtml, visitBodyHtml } from './ops-ui'

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const app = $('#app')
const dialog = $<HTMLDialogElement>('#dialog')
const page = location.pathname.slice(1)
const pages = [['rep','Field desk','desk'],['manager','Manager','chart'],['customers','Customers','users']]
document.title = pages.find(p=>p[0]===page)![1] + ' · PhaseField'

let db: Snapshot
let repId = sessionStorage.getItem('pf-rep') || 'REP_01'
let routeFilter = 'All'
let customerFilter = {q:'',rep:'',balance:''}
let period = 1
let toastTimer: number
let refreshPending = false
let offline = false
let lastOk = 0
const safe = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const money = (n: number) => '₹' + n.toLocaleString('en-IN')
const date = (ms: number, opts: Intl.DateTimeFormatOptions={day:'numeric',month:'short'}) =>
  new Date(ms).toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata',...opts})
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'})
const shortTime = (v:Visit) => istDate(v.at)===db.today ? clock(v.at) : date(v.at)
const store = (id:string) => db.stores.find(s=>s.id===id)!
const rep = (id=repId) => db.reps.find(r=>r.id===id)!
const product = (id:string) => db.products.find(p=>p.id===id)!
const own = () => db.stores.filter(s=>s.rep===repId)
const historyOf = (id:string) => db.visits.filter(v=>v.shop===id)
// Unpaid promised rupees. A demo receipt shrinks this and the outstanding balance together.
const promised = (id:string) => committedRupees(db,id)
const initials = (name:string) => name.split(' ').map(s=>s[0]).slice(0,2).join('')
const tone = (id:string) => ['sky','violet','mint','amber','rose'][((Number(id.slice(-2))||0)+2)%5]
const outletStatus=(s:Store)=>s.verification?`<sub class="pf-status">New outlet · ${s.verification==='pending'?'Pending verification':'Verified'}</sub>`:''
const badge = (name:string,color='sky') => `<span class="badge ${color}">${i(name,20)}</span>`
const avatar = (id:string) => `<span class="avatar ${tone(id)}">${initials(rep(id).name)}</span>`
const blank = (title:string) => `<div class="empty">${i('list',24)}${title}</div>`
const option = (value:string,label:string,current:string) => `<option value="${safe(value)}" ${value===current?'selected':''}>${safe(label)}</option>`
const smallBtn = (action:string,name:string,icon:string) => `<button class="btn white" data-do="${action}">${i(icon)}${name}</button>`
const catalogButton = smallBtn('catalog','Product catalog','package')
const actionBtn = (shop='') => `<button class="btn primary" data-do="log" data-id="${shop}">${i('plus',19)}Log visit</button>`
const search = (id:string,placeholder:string,value='') => `<label class="search">${i('search')}<input type="search" id="${id}" aria-label="${placeholder}" placeholder="${placeholder}" value="${safe(value)}"></label>`
const segment = (action:string,options:string[],selected:string) =>
  `<div class="segment">${options.map(opt=>`<button data-do="${action}" data-id="${opt}" aria-pressed="${selected===opt}">${opt}</button>`).join('')}</div>`

function notify(message:string) {
  const t = $('#toast')
  t.textContent=message
  t.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer=window.setTimeout(()=>t.classList.remove('show'),3500)
}

async function request(path='',body?:unknown):Promise<Snapshot> {
  const res=await fetch('/api/demo'+path,body ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  } : {})
  const result=await res.json()
  if(!res.ok) throw new Error(result.error || 'Request failed.')
  return result
}

async function post(path:string,body:unknown) {
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const data=await res.json().catch(()=>null)
  if(!res.ok) throw new Error(data?.error || 'Request failed.')
  return data
}

const offlineBanner = () => offline
  ? `<div class="pf-offline" role="alert">Cannot reach the PhaseField server. Showing data from ${lastOk?clock(lastOk):'earlier'}. Retrying every 2 seconds.</div>` : ''

function header() {
  return offlineBanner()+`<header><div class="wrap topbar">
    <a href="/rep" class="brand" aria-label="PhaseField home"><img src="/mark.svg" alt="" width="32" height="32"><span class="pf-word">Phase<em>Field</em></span></a>
    <nav>${pages.map(([path,name,icon])=>`<a href="/${path}" ${page===path?'aria-current="page"':''}>${i(icon)}${name}</a>`).join('')}</nav>
    <div class="account">
      <span class="pf-live ${offline?'off':''}" role="status"><i></i>${offline?'Offline':'Live'}</span>
      <button class="demo" data-do="demo"><span class="dot"></span>Demo<span class="wide"> data</span>${i('down',14)}</button>
      <span class="rule"></span>
      <button class="user" data-do="rep" aria-label="Switch field representative">${avatar(repId)}<strong>${rep().name}</strong>${i('down',15)}</button>
    </div>
  </div></header>`
}

function title(name:string,buttons:string) {
  return `<div class="title"><div><h1>${name}</h1>
    <div class="subtitle">${i('cal',15)} ${date(dayStart(db.today),{weekday:'long',day:'numeric',month:'long',year:'numeric'})}
    <b>·</b>${i('pin',15)} Jaipur<span class="wide">, Rajasthan</span></div></div>
    <div class="actions">${buttons}</div></div>`
}

// Re-render the page behind any dialog without losing scroll position or the focused field.
function renderKeep() {
  const y=window.scrollY ?? 0
  const active=document.activeElement as HTMLInputElement|null
  const id=active?.id, from=active?.selectionStart, to=active?.selectionEnd
  render()
  window.scrollTo?.(0,y)
  const el=id ? document.getElementById?.(id) as HTMLInputElement|null : null
  if(el){ el.focus(); try{ if(from!=null) el.setSelectionRange(from,to ?? from) }catch{} }
}

function render() {
  ensureOpsStyle()
  if(!db.reps.some(r=>r.id===repId)) repId=db.reps[0].id
  app.innerHTML='<a class="skip" href="#main">Skip to main content</a>'+header()+`<main class="wrap" id="main" tabindex="-1">${page==='rep'?fieldDesk():page==='manager'?manager():customers()}
    <footer><span>${i('db',14)} Local demo · Fictional records · IST</span><button data-do="demo">Demo settings ${i('right',14)}</button></footer></main>`
}

function fieldDesk() {
  const hour=new Date(Date.now()+19800000).getUTCHours()
  const greeting=hour<12?'morning':hour<17?'afternoon':'evening'
  const list=own()
  const visits=db.visits.filter(v=>v.rep===repId)
  const today=visits.filter(v=>istDate(v.at)===db.today)
  const done=new Set(today.filter(v=>list.some(s=>s.id===v.shop)).map(v=>v.shop))
  const pending=list.filter(s=>!done.has(s.id))
  const next=pending[0]
  const pct=Math.round(done.size/list.length*100)
  const route=[...pending,...list.filter(s=>done.has(s.id))]
    .filter(s=>routeFilter==='All'||(routeFilter==='Visited')===done.has(s.id))
  return title(`Good ${greeting}, ${rep().name.split(' ')[0]}`,catalogButton+smallBtn('log','Manual visit','plus'))+
  `<div class="grid">
    <section class="hero">
      <div class="eyebrow">${i('route',18)} ${next?'Next stop':'Daily route complete'}</div>
      <h2>${next?safe(next.name):'All outlets visited'}</h2>
      <div class="hero-meta">${next?`${i('pin',16)}${safe(next.area)} <span></span> ${next.due?money(next.due)+' due':'No dues'}`:'Your visit history is up to date.'}</div>
      <div class="hero-actions">${next?`<button class="btn" data-do="voice" data-id="record">${i('mic',18)} Record visit</button>
        <button class="hero-link" data-do="profile" data-id="${next.id}">View profile</button>`:
        `<button class="btn" data-do="history" data-id="${repId}">View history ${i('arrow')}</button>`}</div>
    </section>
    <section class="card progress">
      <div class="section-head"><h2>Today’s progress</h2><span class="pct">${pct}%</span></div>
      <div class="track">${list.map((_,idx)=>`<span class="${idx<done.size?'filled':''}"></span>`).join('')}</div>
      <div class="desc"><strong>${done.size} of ${list.length}</strong> outlets visited</div>
      <div class="stat-row">
        <div><span>${i('cart',17)} Orders booked</span><strong>${money(sum(today,v=>v.total))}</strong></div>
        <div><span>${i('wallet',17)} Total dues</span><strong>${money(sum(list,s=>s.due))}</strong></div>
      </div>
    </section>
    ${captureBar()}
    <section class="card">
      <div class="section-head padded"><h2>My outlets <small>${list.length}</small></h2>${segment('filter',['All','Pending','Visited'],routeFilter)}</div>
      <div class="rows">${route.map(s=>`<button class="row" data-do="profile" data-id="${s.id}">
        ${badge('store',tone(s.id))}<span class="flex"><strong>${safe(s.name)}</strong><sub>${safe(s.area)}</sub>${outletStatus(s)}</span>
        <span class="money">${s.due?money(s.due)+' due':'No dues'}</span>
        ${done.has(s.id)?'<span class="tag mint">Visited</span>':'<span class="tag amber">Pending</span>'}${i('right',16)}</button>`).join('')||blank('No outlets in this view.')}</div>
    </section>
    <section class="card activity">
      <div class="section-head padded"><h2>Recent activity</h2><button class="link" data-do="history" data-id="${repId}">View all ${i('arrow',15)}</button></div>
      <div class="timeline">${activity(visits).slice(0,4).join('')||blank('No visits recorded yet.')}</div>
    </section>
  </div>`
}

// One summary per confirmed visit: customer and locality, time, order, promise (never money received), alerts.
function activity(visits:Visit[]) {
  return visits.map(v=>{
    const s=store(v.shop)
    const pills=[v.total?`<span class="pf-pill sky">Order ${money(v.total)}</span>`:'<span class="pf-pill">No order</span>']
    for(const p of db.promises.filter(p=>p.visit===v.id)){
      const detail=p.remainingPaise===0?'fulfilled · demo':p.receivedPaise?inrPaise(p.remainingPaise)+' pending':p.status
      pills.push(`<span class="pf-pill ${p.remainingPaise?'violet':'mint'}">Promise ${inrPaise(p.amountPaise)} · ${detail}</span>`)
    }
    if(v.alert) pills.push(`<span class="pf-pill amber">${v.alert.startsWith('Stock-out')?'Stock-out reported':'Market alert'}</span>`)
    return `<button class="event pf-visit" data-do="visit" data-id="${v.id}">
      ${badge(v.total?'cart':'pin',v.total?'sky':'mint')}<span class="flex"><strong>${safe(s.name)} · ${safe(s.area)}</strong>
      <span class="pf-pills">${pills.join('')}</span></span>
      <span class="pf-when"><time>${shortTime(v)}</time><span class="tag mint">Confirmed</span></span></button>`
  })
}

function customers() {
  return title('Customers',catalogButton)+`<section class="card directory">
    <div class="controls">${search('shopSearch','Search stores, areas or IDs',customerFilter.q)}
    <select id="repFilter" aria-label="Filter by representative"><option value="">All reps</option>
      ${db.reps.map(r=>option(r.id,r.name,customerFilter.rep)).join('')}</select>
    <select id="balance" aria-label="Filter by balance"><option value="">All balances</option>
      ${['Has dues','No dues','Has promise'].map(b=>option(b,b,customerFilter.balance)).join('')}</select></div>
    <div id="shopResults">${customerRows()}</div></section>`
}
function customerRows() {
  const f=customerFilter
  const list=db.stores.filter(s=>(!f.rep||s.rep===f.rep) &&
    (s.name+' '+s.area+' '+s.id+' '+s.contact+' '+(s.city||'Jaipur')).toLowerCase().includes(f.q.trim().toLowerCase()) &&
    (!f.balance || (f.balance==='Has promise'?promised(s.id)>0:(f.balance==='Has dues')===(s.due>0))))
  return `<div class="dirgrid tablehead"><span>Outlet (${list.length})</span><span>Field rep</span><span>Last visit</span><span>Outstanding</span><span></span></div>
    ${list.map(s=>`<button data-do="profile" data-id="${s.id}" class="dirgrid">
      <span class="pair">${badge('store',tone(s.id))}<span><strong>${safe(s.name)}</strong><sub>${safe(s.area)} · ${s.id}</sub>${outletStatus(s)}</span></span>
      <span>${rep(s.rep).name}</span><span>${historyOf(s.id).length?shortTime(historyOf(s.id)[0]):'—'}</span>
      <strong>${money(s.due)}${promised(s.id)?`<sub>${money(promised(s.id))} promised · not received</sub>`:''}</strong>${i('right',16)}</button>`).join('')||blank('No matching outlets. Try another area or rep.')}`
}

const decisionLabels={pending:'Pending review',mapped:'Mapped to existing SKU',added:'Added to catalogue',rejected:'Rejected',competitor:'Competitor intelligence'}
function requestDetails(r:ProductRequest) {
  const s=store(r.shop)
  const qty=[r.qty,r.unit].filter(Boolean).join(' ')
  const sku=r.sku?product(r.sku):null
  return `<div class="pf-demand"><strong>${safe(r.name)}</strong> · ${safe(qty || 'Quantity and unit unknown')}
    ${r.brand?' · '+safe(r.brand):''}<sub>${safe(s.name)} · ${safe(s.area)} · ${safe(rep(r.rep).name)} · ${date(r.at,{year:'numeric',day:'numeric',month:'short'})}</sub>
    ${r.name!==r.originalName?`<sub>Extracted as “${safe(r.originalName)}”</sub>`:''}
    ${r.evidence?`<q>${safe(r.evidence)}</q>`:'<sub>Manual entry · no transcript evidence</sub>'}
    ${r.notes?`<sub>Rep observation · ${safe(r.notes)}</sub>`:''}
    <sub>${decisionLabels[r.status]}${sku?' · '+safe(sku.name)+' · '+sku.id:''} · No sale</sub></div>`
}
function masterQueues() {
  const outlets=db.stores.filter(s=>s.verification).sort((a,b)=>Number(b.verification==='pending')-Number(a.verification==='pending'))
  const requests=[...db.requests].sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending'))
  // Count identical labels only. Distinct variants stay separate, and each decision has its own source.
  const label=(r:ProductRequest)=>JSON.stringify([r.name,r.brand,r.unit].map(v=>v.trim().replace(/\s+/g,' ').toLowerCase()))
  const counts=new Map<string,number>()
  for(const r of requests) if(r.status==='pending') counts.set(label(r),(counts.get(label(r))||0)+1)
  return `<section class="card pf-master"><div class="section-head padded"><h2>Product requests <small>${requests.filter(r=>r.status==='pending').length} pending</small></h2></div>
    <sub>All dates · Potential demand and reported competitor activity. Excluded from sales.</sub>
    ${requests.map(r=>`<article>${requestDetails(r)}
      ${r.status==='pending' && counts.get(label(r))!>1?`<sub>${counts.get(label(r))} pending with the same label</sub>`:''}
      <div class="actions">${r.status==='pending'?`<button class="btn white" data-do="reviewProduct" data-id="${r.id}">Review request</button>`:''}
      <button class="link" data-do="visit" data-id="${r.visit}">Source visit</button></div></article>`).join('')||'<p>No requests yet.</p>'}
    </section><section class="card pf-master"><div class="section-head padded"><h2>New outlets <small>${outlets.filter(s=>s.verification==='pending').length} pending</small></h2></div>
    <sub>All dates · Manager review is simulated in this local demo.</sub>
    ${outlets.map(s=>`<article><strong>${safe(s.name)}</strong> · ${safe(s.area)}, ${safe(s.city!)}
      <sub>${safe(rep(s.rep).name)} · ${s.verification==='pending'?'Pending verification':'Verified'}</sub>
      ${balanceReport(s)}<div class="actions">
      ${s.verification==='pending'?`<button class="btn white" data-do="reviewOutlet" data-id="${s.id}">Review outlet</button>`:''}
      <button class="link" data-do="profile" data-id="${s.id}">Customer profile</button>
      <button class="link" data-do="visit" data-id="${s.firstVisit}">First visit</button></div></article>`).join('')||'<p>No new outlets yet.</p>'}
    </section>`
}
function balanceReport(s:Store) {
  return s.balanceNote || s.balanceEvidence ? `<div class="callout"><strong>Unverified balance · review separately</strong>
    ${s.balanceEvidence?`<p><q>${safe(s.balanceEvidence)}</q></p>`:''}
    ${s.balanceNote?`<p>Rep note · ${safe(s.balanceNote)}</p>`:''}
    <sub>Excluded from outstanding. Verifying the outlet leaves this report unverified.</sub></div>` : ''
}
function reviewMaster(id:string,outlet:boolean) {
  const s=outlet?store(id):null
  const r=db.requests.find(item=>item.id===id)
  modal(outlet?'Verify new outlet':'Review product request',`<form id="masterForm" data-id="${id}" data-revision="${db.revision}">
    <p class="pf-tlnote">Demo manager approval · Roles are simulated. This decision will never book a sale or change a balance.</p>
    ${s?`<strong>${safe(s.name)} · ${safe(s.area)}, ${safe(s.city!)}</strong>
      <p>${safe([s.contact,s.phone,s.address,s.category].filter(Boolean).join(' · '))}</p>
      ${balanceReport(s)}<input type="hidden" name="action" value="verify">`:
    `${requestDetails(r!)}
      <label>Decision<select name="action" id="masterAction" required><option value="">Select a decision…</option>
        <option value="mapped">Map to existing SKU</option><option value="added">Register new catalogue product</option>
        <option value="competitor">Competitor intelligence</option><option value="rejected">Reject request</option></select></label>
      <fieldset hidden disabled data-mode="mapped"><label>Existing SKU<select name="sku" required><option value="">Select a product…</option>
        ${db.products.map(p=>option(p.id,[p.name,p.pack,p.id].filter(Boolean).join(' · '),'')).join('')}</select></label></fieldset>
      <fieldset hidden disabled data-mode="added">
        <label>Product name<input name="name" maxlength="120" required></label>
        <div class="cols"><label>Pack or variant<input name="pack" maxlength="60"></label>
          <label>Brand<input name="brand" maxlength="80"></label></div>
        <label>Category<input name="category" maxlength="80"></label>
        <div class="cols"><label>Selling unit<select name="unit" required><option value="">Choose unit…</option><option value="carton">Carton</option></select></label>
        <label>Price per carton (₹)<input name="price" required inputmode="decimal" placeholder="0.00"></label></div>
        <sub>The server assigns the SKU. Enter the distributor’s price. Only carton sales are supported.</sub>
      </fieldset>`}
    <p id="masterError" role="alert"></p><div class="form-actions"><button type="button" class="btn white" data-do="close">Cancel</button>
    <button type="submit" class="btn primary">${s?'Verify outlet':'Confirm decision'}</button></div></form>`)
}
async function saveMaster(form:HTMLFormElement) {
  const submit=form.querySelector<HTMLButtonElement>('[type=submit]')!
  if(submit.disabled || page!=='manager')return
  submit.disabled=true
  try{
    const response=await fetch('/api/manager/review',{method:'POST',
      headers:{'Content-Type':'application/json','X-PhaseField':'demo-manager'},
      body:JSON.stringify({...Object.fromEntries(new FormData(form)),id:form.dataset.id,revision:form.dataset.revision,confirm:'DEMO_MANAGER_REVIEW'})})
    const result=await response.json()
    if(!response.ok)throw new Error(result.error)
    db=result
    if(form.isConnected)dialog.close()
    renderKeep()
    notify('Review saved · No change to booked sales')
  }catch(error){
    submit.disabled=false
    if(form.isConnected) $('#masterError').textContent=(error as Error).message
  }
}

function manager() {
  const start=dayStart(db.today)
  // Every figure is derived from the same SQLite snapshot as the rep screens. Drafts are never part of it.
  const m=managerMetrics(db,period)
  const visits=m.visits, cov=m.coverage
  const stat=(icon:string,color:string,name:string,number:string,detail:string) =>
    `<div class="card stat"><div>${badge(icon,color)}${name}</div><b>${number}</b><sub>${detail}</sub></div>`
  const trend=Array.from({length:7},(_,idx)=>{
    const ms=start-(6-idx)*DAY
    const rows=db.visits.filter(v=>istDate(v.at)===istDate(ms))
    return {ms,amt:sum(rows,v=>v.total)}
  })
  const max=Math.max(...trend.map(day=>day.amt),1)
  return title('Manager overview',segment('period',['Today','7 days','30 days'],period===1?'Today':period+' days'))+
  `<p class="pf-tlnote">The filter covers orders, visits, alerts, receipts and location. Promises, upcoming follow-ups and the action queue show current obligations across all dates.</p><div class="stats">
    ${stat('cart','sky','Orders booked',money(m.booked),m.orders.length+' orders · declined items excluded')}
    ${stat('pin','mint','Confirmed visits',String(visits.length),m.outlets+' distinct outlets')}
    ${stat('wallet','violet','Outstanding promises',inrPaise(m.openPaise),m.openPromises.length+' open · promised, not received')}
    ${stat('clock','rose','Overdue promises',inrPaise(m.overduePaise),m.overdue.length+' past their due date')}
    ${stat('cal','sky','Upcoming follow-ups',String(m.followUps.length),'Due in the next 7 days')}
    ${stat('flag','amber','Market alerts',String(m.alerts.length),'Internal · reported by reps')}
    ${stat('wallet','mint','Demo receipts',inrPaise(m.receiptPaise),m.receiptCount+' simulated · not verified payments')}
    ${stat('pin','sky','Location coverage',cov.near+cov.outside?Math.round(100*cov.near/cov.total)+'% near':'No location data',cov.near+' near · '+cov.outside+' outside · '+cov.unknown+' unknown · '+cov.sample+' sample')}
  </div>
  <div class="grid manager">
    ${masterQueues()}
    <section class="card trend"><div class="section-head"><h2>Order trend</h2><span class="hint">Last 7 days</span></div>
    <div class="bar-chart">${trend.map(day=>`<button class="day" data-do="day" data-id="${day.ms}">
      <span class="bar-area"><span class="bar" style="height:${100*day.amt/max}%"><b>${money(day.amt)}</b></span></span>
      <span>${date(day.ms,{weekday:'short'})}</span></button>`).join('')}</div>
    </section>
    <section class="card"><div class="section-head padded"><h2>Action queue</h2><button class="link" data-do="alerts">View all ${i('arrow',15)}</button></div>
      ${queueHtml(db,5)}${queueRules()}</section>
    <section class="card"><div class="section-head padded"><h2>Market intelligence · internal</h2></div>${marketHtml({...db,alerts:m.alerts},6)}</section>
    <section class="card"><div class="section-head padded"><h2>Location coverage</h2><span class="hint">${period===1?'Today':'Last '+period+' days'}</span></div>${coverageHtml(db,period)}</section>
    <section class="card team"><div class="section-head padded"><h2>Team performance</h2><span class="hint">${period===1?'Today':'Last '+period+' days'}</span></div>
      <div class="teamrow tablehead"><span>Representative</span><span>Visits</span><span>Orders</span><span>Booked</span><span>Promised</span><span></span></div>
      ${db.reps.map(r=>{
        const rows=visits.filter(v=>v.rep===r.id)
        return `<button class="teamrow" data-do="history" data-id="${r.id}"><span class="pair">${avatar(r.id)}<strong>${r.name}</strong></span>
        <span>${rows.length}</span><span>${rows.filter(v=>v.total).length}</span><strong>${money(sum(rows,v=>v.total))}</strong>
        <span>${money(sum(rows,v=>v.promised))}</span>${i('right',16)}</button>`
      }).join('')}
    </section></div>`
}

function modal(title:string,content:string) {
  dialog.innerHTML=`<div class="dialog-head"><h2 id="dialogTitle">${title}</h2><button class="close" data-do="close" aria-label="Close">${i('x',21)}</button></div>
    <div class="dialog-content">${content}</div>`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop=0
  dialog.querySelector<HTMLInputElement>('input[type="search"]')?.focus()
}
function visitRows(visits:Visit[]) {
  return visits.map(v=>`<button class="row" data-do="visit" data-id="${v.id}">
    ${badge(v.total?'cart':'pin',v.total?'sky':'mint')}<span class="flex"><strong>${safe(store(v.shop).name)}</strong>
    <sub>${date(v.at)} · ${clock(v.at)} · ${rep(v.rep).name}</sub></span><strong>${v.total?money(v.total):'Visit'}</strong>${i('right',16)}</button>`).join('')||blank('No visits recorded.')
}
// Newest first. Orders, promises, simulated receipts, follow-ups and internal observations are labelled separately.
function timelineRows(visits:Visit[]) {
  return visits.map(v=>{
    const ps=db.promises.filter(p=>p.visit===v.id)
    const receipts=ps.flatMap(p=>p.receipts)
    const alerts=db.alerts.filter(a=>a.visit===v.id)
    const follow=db.followUps.filter(f=>f.visit===v.id)
    const pills=[v.total?`<span class="pf-pill sky">Order ${money(v.total)}</span>`:'<span class="pf-pill">No order</span>']
    for(const p of ps) pills.push(`<span class="pf-pill violet">Promise ${inrPaise(p.amountPaise)} · ${safe(p.status)}</span>`)
    for(const r of receipts) pills.push(`<span class="pf-pill mint">Simulated receipt ${inrPaise(r.amountPaise)}</span>`)
    if(follow.length) pills.push(`<span class="pf-pill">${follow.length} follow-up${follow.length===1?'':'s'}</span>`)
    for(const a of alerts) pills.push(`<span class="pf-pill amber">${a.kind==='stock-out'?'Stock-out':'Competitor'} · internal</span>`)
    if(db.ai.includes(v.id)) pills.push('<span class="pf-pill">Evidence and corrections</span>')
    return `<button class="row pf-tl" data-do="visit" data-id="${v.id}">${badge(v.total?'cart':'pin',v.total?'sky':'mint')}
      <span class="flex"><strong>${date(v.at)} · ${clock(v.at)} · ${safe(rep(v.rep).name)}</strong><span class="pf-pills">${pills.join('')}</span></span>${i('right',16)}</button>`
  }).join('')||blank('No visits recorded.')
}
// Customers are always resolved by their unique SQLite id (SHOP_03 and SHOP_05 are both Gupta General Store).
function profile(id:string,focus='') {
  const s=store(id), visits=historyOf(id)
  modal(safe(s.name),`<div class="kicker">${i('pin',16)} ${safe(s.area)}, ${safe(s.city||'Jaipur')} · ${s.id}</div>${outletStatus(s)}
    <div class="info"><div><sub>Outstanding</sub><b>${money(s.due)}</b></div>
      <div><sub>Promised, unpaid</sub><b>${money(promised(id))}</b></div>
      <div><sub>Uncommitted</sub><b>${money(s.due-promised(id))}</b></div></div>
    <p>${safe([s.contact,s.phone,s.address,s.category,'Sending disabled'].filter(Boolean).join(' · '))}</p>
    ${balanceReport(s)}
    ${briefHtml(db,id)}${focus?focusBox(db,focus):''}
    ${focus && !db.promises.some(p=>p.shop===id && p.visit!==focus)?'':`<h3>${focus?'Other payment promises':'Payment promises'}</h3>${promisesHtml(db,id,focus)}`}
    <div class="section-head"><h3>Visit timeline</h3>${actionBtn(id)}</div><p class="pf-tlnote">Newest first. Select a visit to see its order, evidence and corrections.</p>${timelineRows(visits)}`)
  if(focus) loadEvidence(dialog,db,focus)
}

function visitDetails(v:Visit) {
  modal('Visit details',`<button class="row" data-do="profile" data-id="${v.shop}">${badge('store',tone(v.shop))}
    <span class="flex"><strong>${safe(store(v.shop).name)}</strong><sub>${safe(store(v.shop).area)} · ${v.shop} · Open customer record</sub></span>${i('right')}</button>
    ${visitBodyHtml(db,v)}`)
  loadEvidence(dialog,db,v.id)
}

function productRows(q='') {
  return db.products.filter(p=>(p.name+' '+p.pack+' '+p.id+' '+p.category).toLowerCase().includes(q.toLowerCase().trim()))
    .map(p=>`<div class="row">${badge('package',tone(p.id))}<div class="flex"><strong>${safe([p.name,p.pack].filter(Boolean).join(' · '))}</strong><sub>${safe([p.id,p.brand,p.category].filter(Boolean).join(' · '))}</sub></div><strong>${inrPaise(unitPaise(p))}</strong></div>`).join('')||blank('No matching products.')
}

function logVisit(shopId:string) {
  const s=store(shopId)||own()[0]
  if (s.rep!==repId) {
    modal('Check the visiting rep',`<p>Manual visits are limited to your assigned stores. This outlet belongs to ${safe(rep(s.rep).name)}.</p>
      <p>For a visit by ${safe(rep().name)}, use a voice or typed note on the field desk and select the correct locality.</p>
      <button class="btn white" data-do="close">Close</button>`)
    return
  }
  const assigned=db.stores.filter(o=>o.rep===s.rep)
  modal('Log a visit',`<form id="visitForm" data-uid="${crypto.randomUUID()}">
    <p class="kicker">${i('users',16)} ${rep(s.rep).name} · Manual entry · Demo only</p>
    <label>Outlet<select id="outlet">${assigned.map(o=>option(o.id,o.name+' · '+o.area,s.id)).join('')}</select></label>
    <div class="section-head"><h3>Order lines</h3><button type="button" class="link" data-do="add">${i('plus',16)} Add product</button></div>
    <div id="lines"></div>
    <div class="total"><span>Order total</span><b id="total">₹0</b></div>
    <label>Discussion<textarea id="notes" maxlength="500" placeholder="What did you discuss?" rows="2"></textarea></label>
    <p id="ledger"></p>
    <div class="cols"><label>Payment promise (₹)<input id="amount" type="number" min="0" step="1" placeholder="Optional"></label>
    <label>Promised by<input type="date" id="date" min="${db.today}"></label></div>
    <label>Next action<input id="next" maxlength="200" placeholder="e.g. Check delivery on Tuesday"></label>
    <label>Market alert · internal<input id="alert" maxlength="160" placeholder="Competitor offer or stock-out"></label>
    <div id="formError" role="alert"></div>
    <div class="form-actions"><button class="btn white" type="button" data-do="close">Cancel</button>
    <button class="btn primary" type="submit">${i('check')}Confirm visit</button></div></form>`)
  refreshForm()
}

const val=(id:string)=>$<HTMLInputElement>(id).value

// Live explanation of what the typed amount would do. The server still re-validates everything.
function receiptPreview() {
  const form=document.querySelector<HTMLFormElement>('#receiptForm'), out=document.querySelector('#rPreview')
  if(!form||!out) return
  const a=Number(val('#rAmount')), left=Number(form.dataset.remaining), due=Number(form.dataset.due)
  out.textContent=(!Number.isInteger(a)||a<1||a*100>left||a>due)
    ? 'Enter a whole-rupee amount within the remaining promise.'
    : (a*100===left?'Full receipt: the promise will be marked fulfilled.':'Partial receipt: the promise stays open.')+' Remaining promise '+inrPaise(left-a*100)+' · outstanding balance '+money(due-a)+'.'
}
// Demo-only. The receipt id is generated when the form opens, so a retry can never be counted twice.
async function saveReceipt(btn:HTMLButtonElement) {
  const form=$<HTMLFormElement>('#receiptForm'), err=$('#rError')
  const amount=Number(val('#rAmount'))
  if(!Number.isInteger(amount)||amount<1){err.textContent='Enter a whole-rupee amount of ₹1 or more.';return}
  if(!$<HTMLInputElement>('#rConfirm').checked){err.textContent='Tick the confirmation box to record this simulated receipt.';return}
  btn.disabled=true
  err.textContent=''
  try {
    const res=await post('/api/receipts',{receiptId:form.dataset.rid,promise:form.dataset.promise,amount,confirm:'RECORD_DEMO_RECEIPT',revision:db.revision})
    db=res.snapshot
    render()
    profile(res.result.shopId,db.promises.find(p=>p.id===res.result.promiseId)?.visit||'')
    notify((res.result.replayed?'Receipt was already recorded · ':'Demo receipt recorded · ')+store(res.result.shopId).name)
  }catch(e) {
    btn.disabled=false
    if(form.isConnected) err.textContent=(e as Error).message
  }
}
function orderLines() {
  return Array.from(document.querySelectorAll('.order-line'),row=>({
    sku:row.querySelector('select')!.value,qty:Number(row.querySelector('input')!.value)
  }))
}
function addLine() {
  const lines=orderLines()
  const choice=db.products.find(p=>!lines.some(l=>l.sku===p.id))
  if(!choice) return
  $('#lines').insertAdjacentHTML('beforeend',`<div class="order-line">
    <select aria-label="Product">${db.products.map(p=>option(p.id,p.name+' · '+p.pack+' · '+money(p.price)+'/ctn',choice.id)).join('')}</select>
    <input aria-label="Cartons" type="number" value="1" step="1" min="1" max="999" required>
    <button class="close" aria-label="Remove item" type="button" data-do="remove">${i('x')}</button></div>`)
  refreshForm()
}
function refreshForm() {
  const s=store(val('#outlet'))
  const available=s.due-promised(s.id)
  $('#ledger').textContent=money(s.due)+' outstanding · '+money(available)+' without a promise'
  $<HTMLInputElement>('#amount').max=String(available)
  $<HTMLInputElement>('#date').required=Number(val('#amount'))>0
  $<HTMLInputElement>('#date').disabled=!(Number(val('#amount'))>0)
  $('#total').textContent=inrPaise(sum(orderLines(),l=>unitPaise(product(l.sku))*l.qty))
  $('#formError').textContent=''
}

dialog.addEventListener('submit',async e=>{
  e.preventDefault()
  const form=e.target as HTMLFormElement
  if(form.id==='masterForm')return saveMaster(form)
  if(form.id!=='visitForm')return
  const save=form.querySelector('button[type="submit"]') as HTMLButtonElement
  if(save.disabled)return
  const shop=val('#outlet')
  const payload={id:form.dataset.uid,revision:db.revision,shop,rep:repId,
    lines:orderLines(),promised:Number(val('#amount')),deadline:val('#date'),
    notes:val('#notes'),next:val('#next'),alert:val('#alert')}
  save.disabled=true
  try {
    db=await request('/visits',payload)
    dialog.close()
    routeFilter='All'
    render()
    notify('Visit saved · '+store(shop).name)
  }catch(err) {
    save.disabled=false
    if(form.isConnected) $('#formError').textContent=(err as Error).message
  }
})

document.addEventListener('input',e=>{
  const el=e.target as HTMLInputElement
  if(el.id==='masterAction')for(const f of dialog.querySelectorAll<HTMLFieldSetElement>('fieldset[data-mode]'))
    f.disabled=f.hidden=f.dataset.mode!==el.value
  if(el.closest('#visitForm')) refreshForm()
  if(el.id==='rAmount')receiptPreview()
  if(el.id==='catalogSearch')$('#productResults').innerHTML=productRows(el.value)
  if(['shopSearch','repFilter','balance'].includes(el.id)){
    customerFilter={q:val('#shopSearch'),rep:val('#repFilter'),balance:val('#balance')}
    $('#shopResults').innerHTML=customerRows()
  }
})

document.addEventListener('click',async e=>{
  const btn=(e.target as Element).closest<HTMLButtonElement>('button[data-do]')
  if(!btn) return
  const id=btn.dataset.id||''
  switch(btn.dataset.do) {
    case 'reviewProduct': case 'reviewOutlet': if(page==='manager')reviewMaster(id,btn.dataset.do==='reviewOutlet');break
    case 'voice':openNote(dialog,modal,db,repId,id);break
    case 'close': dialog.close(); break
    case 'filter': routeFilter=id;render();break
    case 'period': period=parseInt(id)||1;render();break
    case 'rep':
      modal('Switch field rep',db.reps.map(r=>`<button class="row" data-do="choose" data-id="${r.id}">${avatar(r.id)}
      <span class="flex"><strong>${r.name}</strong><sub>${[...new Set(db.stores.filter(s=>s.rep===r.id).map(s=>safe(s.area)))].join(' · ')}</sub></span>
      ${i(r.id===repId?'check':'right')}</button>`).join(''));break
    case 'choose':
      repId=id;sessionStorage.setItem('pf-rep',id);dialog.close()
      routeFilter='All'
      if(page==='customers') customerFilter.rep=id
      if(page==='manager') location.assign('/rep')
      else render()
      break
    case 'catalog':
      modal('Product catalog',`<p>${db.products.length} SKUs · Fictional trade prices per carton</p>${search('catalogSearch','Search products or SKU')}<div id="productResults">${productRows()}</div>`); break
    case 'profile': profile(id);break
    case 'visit': visitDetails(db.visits.find(v=>v.id===id)!);break
    case 'history': modal(rep(id).name+' · All visits',visitRows(db.visits.filter(v=>v.rep===id)));break
    case 'day': modal(date(+id,{weekday:'long',day:'numeric',month:'short'}),visitRows(db.visits.filter(v=>istDate(v.at)===istDate(+id))));break
    case 'alerts': modal('Action queue · all customers',queueHtml(db,100)+queueRules()+'<h3>Market intelligence · internal</h3>'+marketHtml(db,50));break
    case 'focus': profile(id,btn.dataset.visit||'');break
    case 'coverage': modal('Location classifications',coverageDetailHtml(db,period));break
    case 'receipt': modal('Record demo receipt',receiptFormHtml(db,id,crypto.randomUUID()));receiptPreview();break
    case 'rfull': {const box=$<HTMLInputElement>('#rAmount');box.value=box.max;receiptPreview();break}
    case 'receiptSave': await saveReceipt(btn);break
    case 'demo': modal('Demo settings',`<p>This local workspace uses fictional Jaipur stores, contacts, visit history and prices. No messages are sent.</p>
      <div class="info"><div><sub>Stores</sub><b>${db.stores.length}</b></div><div><sub>Products</sub><b>${db.products.length}</b></div><div><sub>Reps</sub><b>${db.reps.length}</b></div><div><sub>Visits</sub><b>${db.visits.length}</b></div></div>
      <p>Resetting removes all added demo visits and restores the original records relative to today.</p>
      ${smallBtn('askReset','Reset demo data','reset')}`); break
    case 'askReset': modal('Reset demo data?',`<p>All added demo outlets, products, requests, decisions, orders, notes and promises will be removed from this laptop. This cannot be undone.</p>
      <div class="actions">${smallBtn('close','Cancel','x')}<button class="btn danger" data-do="reset">Reset demo</button></div><div id="resetError" role="alert"></div>`); break
    case 'reset':
      btn.disabled=true
      try {
        db=await request('/reset',{confirm:'RESET_DEMO',revision:db.revision})
        dialog.close();repId=db.reps[0].id;sessionStorage.setItem('pf-rep',repId)
        customerFilter={q:'',rep:'',balance:''};routeFilter='All';period=1
        render();notify('Demo data restored')
      } catch(err) { btn.disabled=false;$('#resetError').textContent=(err as Error).message }
      break
    case 'log':logVisit(id);break
    case 'add':addLine();break
    case 'remove':btn.closest('.order-line')?.remove();refreshForm();break
    case 'retry':location.reload();break
  }
})

// Polls every 2 s. One request at a time, no render unless the data really changed, and nothing is touched
// while a dialog (and therefore possibly an unsaved form) is open, except a demo reset made elsewhere.
async function refresh() {
  if(refreshPending || document.hidden)return
  refreshPending=true
  const previous=db
  try {
    const fresh=await request()
    lastOk=Date.now()
    const wasOffline=offline
    offline=false
    document.body.classList.remove('disconnected')
    if(db!==previous)return
    if(!db){db=fresh;render();return}
    if(dialog.open){
      if(db.revision!==fresh.revision){dialog.close();db=fresh;renderKeep();notify('Demo data was reset. Reopen your work.')}
      else {
        if(wasOffline)renderKeep()
        if(JSON.stringify(fresh)!==JSON.stringify(db) && !dialog.querySelector('[data-newer]') && !dialog.querySelector('#pf-wa')){
          dialog.querySelector('.dialog-head')?.insertAdjacentHTML('afterend','<div data-newer role="status" class="callout">New records are available. Close this view to refresh. Your edits are preserved here.</div>')
        }
      }
      return
    }
    if(wasOffline || JSON.stringify(fresh)!==JSON.stringify(db)){db=fresh;renderKeep()}
  }catch {
    if(!db) app.innerHTML='<div class="splash">Cannot open the local demo. <button class="link" data-do="retry">Retry</button></div>'
    else if(!offline){offline=true;document.body.classList.add('disconnected');if(!dialog.open)renderKeep()}
  }finally {refreshPending=false}
}
refresh()
window.setInterval(refresh,2000)
document.addEventListener('visibilitychange',refresh)
dialog.addEventListener('close',refresh)
