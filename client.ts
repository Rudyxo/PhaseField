import { DAY, dayStart, istDate, sum, type Snapshot, type Visit } from './model'
import { icon as i } from './icons'
import { captureBar, openNote } from './voice'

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
const promised = (id:string) => sum(historyOf(id),v=>v.promised)
const initials = (name:string) => name.split(' ').map(s=>s[0]).slice(0,2).join('')
const tone = (id:string) => ['sky','violet','mint','amber','rose'][(Number(id.slice(-2))+2)%5]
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

function header() {
  return `<header><div class="wrap topbar">
    <a href="/rep" class="brand"><img src="/mark.svg" alt="" width="36" height="36">PhaseField</a>
    <nav>${pages.map(([path,name,icon])=>`<a href="/${path}" ${page===path?'aria-current="page"':''}>${i(icon)}${name}</a>`).join('')}</nav>
    <div class="account">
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

function render() {
  if(!db.reps.some(r=>r.id===repId)) repId=db.reps[0].id
  app.innerHTML=header()+`<main class="wrap">${page==='rep'?fieldDesk():page==='manager'?manager():customers()}
    <footer><span>${i('db',14)} Local demo · Fictional records · IST</span><button data-do="demo">Demo settings ${i('right',14)}</button></footer></main>`
}

function fieldDesk() {
  const hour=new Date(Date.now()+19800000).getUTCHours()
  const greeting=hour<12?'morning':hour<17?'afternoon':'evening'
  const list=own()
  const visits=db.visits.filter(v=>v.rep===repId)
  const today=visits.filter(v=>istDate(v.at)===db.today)
  const done=new Set(today.map(v=>v.shop))
  const pending=list.filter(s=>!done.has(s.id))
  const next=pending[0]
  const pct=Math.round(done.size/list.length*100)
  const route=[...pending,...list.filter(s=>done.has(s.id))]
    .filter(s=>routeFilter==='All'||(routeFilter==='Visited')===done.has(s.id))
  return title(`Good ${greeting}, ${rep().name.split(' ')[0]}`,catalogButton+smallBtn('log','Manual visit','plus'))+
  `<div class="grid">
    <section class="hero">
      <div class="eyebrow">${i('route',18)} ${next?'Next stop':'Daily route complete'}</div>
      <h2>${next?next.name:'All outlets visited'}</h2>
      <div class="hero-meta">${next?`${i('pin',16)}${next.area} <span></span> ${next.due?money(next.due)+' due':'No dues'}`:'Your visit history is up to date.'}</div>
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
        ${badge('store',tone(s.id))}<span class="flex"><strong>${s.name}</strong><sub>${s.area}</sub></span>
        <span class="money">${s.due?money(s.due)+' due':'No dues'}</span>
        ${done.has(s.id)?'<span class="tag mint">Visited</span>':'<span class="tag amber">Pending</span>'}${i('right',16)}</button>`).join('')||blank('No outlets in this view.')}</div>
    </section>
    <section class="card activity">
      <div class="section-head padded"><h2>Recent activity</h2><button class="link" data-do="history" data-id="${repId}">View all ${i('arrow',15)}</button></div>
      <div class="timeline">${activity(visits).slice(0,4).join('')||blank('No visits recorded yet.')}</div>
    </section>
  </div>`
}

function activity(visits:Visit[]) {
  return visits.flatMap(v=>{
    const event=(icon:string,color:string,label:string)=>`<button class="event" data-do="visit" data-id="${v.id}">
      ${badge(icon,color)}<span class="flex"><strong>${label}</strong><sub>${store(v.shop).name}</sub></span><time>${shortTime(v)}</time></button>`
    const events=[v.total?event('cart','sky','Order booked · '+money(v.total)):event('pin','mint','Visit logged')]
    if(v.promised) events.push(event('wallet','violet','Promise · '+money(v.promised)))
    if(v.alert) events.push(event('flag','amber',v.alert.startsWith('Stock-out')?'Stock-out reported':'Market alert'))
    return events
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
    (s.name+' '+s.area+' '+s.id+' '+s.contact).toLowerCase().includes(f.q.trim().toLowerCase()) &&
    (!f.balance || (f.balance==='Has promise'?promised(s.id)>0:(f.balance==='Has dues')===(s.due>0))))
  return `<div class="dirgrid tablehead"><span>Outlet (${list.length})</span><span>Field rep</span><span>Last visit</span><span>Outstanding</span><span></span></div>
    ${list.map(s=>`<button data-do="profile" data-id="${s.id}" class="dirgrid">
      <span class="pair">${badge('store',tone(s.id))}<span><strong>${s.name}</strong><sub>${s.area} · ${s.id}</sub></span></span>
      <span>${rep(s.rep).name}</span><span>${historyOf(s.id).length?shortTime(historyOf(s.id)[0]):'—'}</span>
      <strong>${money(s.due)}</strong>${i('right',16)}</button>`).join('')||blank('No matching outlets. Try another area or rep.')}`
}

function manager() {
  const start=dayStart(db.today)
  const visits=db.visits.filter(v=>v.at>=start-(period-1)*DAY)
  const orders=visits.filter(v=>v.total>0)
  const overdue=db.visits.filter(v=>v.promised && v.deadline<db.today)
  const signals=db.visits.filter(v=>v.alert)
  const flags=[...new Set([...signals.slice(0,1),...overdue,...signals])]
  const stat=(icon:string,color:string,name:string,number:string,detail:string) =>
    `<div class="card stat"><div>${badge(icon,color)}${name}</div><b>${number}</b><sub>${detail}</sub></div>`
  const trend=Array.from({length:7},(_,idx)=>{
    const ms=start-(6-idx)*DAY
    const rows=db.visits.filter(v=>istDate(v.at)===istDate(ms))
    return {ms,amt:sum(rows,v=>v.total)}
  })
  const max=Math.max(...trend.map(day=>day.amt),1)
  return title('Manager overview',segment('period',['Today','7 days','30 days'],period===1?'Today':period+' days'))+
  `<div class="stats">
    ${stat('cart','sky','Orders booked',money(sum(orders,v=>v.total)),orders.length+' orders')}
    ${stat('pin','mint','Visits logged',String(visits.length),new Set(visits.map(v=>v.shop)).size+' distinct outlets')}
    ${stat('wallet','violet','Promises made',money(sum(visits,v=>v.promised)),visits.filter(v=>v.promised).length+' commitments')}
    ${stat('flag','amber','Market alerts',String(visits.filter(v=>v.alert).length),'Reported by field reps')}
  </div>
  <div class="grid manager">
    <section class="card trend"><div class="section-head"><h2>Order trend</h2><span class="hint">Last 7 days</span></div>
    <div class="bar-chart">${trend.map(day=>`<button class="day" data-do="day" data-id="${day.ms}">
      <span class="bar-area"><span class="bar" style="height:${100*day.amt/max}%"><b>${money(day.amt)}</b></span></span>
      <span>${date(day.ms,{weekday:'short'})}</span></button>`).join('')}</div>
    </section>
    <section class="card"><div class="section-head padded"><h2>Needs attention</h2><button class="link" data-do="alerts">View all ${i('arrow',15)}</button></div>
      <div class="flaglist">${flags.slice(0,3).map(flagRow).join('')||blank('No alerts.')}</div></section>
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

function flagRow(v:Visit) {
  const late=v.promised && v.deadline<db.today
  const info=[late?money(v.promised)+' overdue · '+date(dayStart(v.deadline)):'',safe(v.alert)].filter(Boolean).join(' · ')
  return `<button class="row" data-do="visit" data-id="${v.id}">${badge(late?'clock':'flag',late?'rose':'amber')}
    <span class="flex"><strong>${store(v.shop).name}</strong><sub>${info}</sub></span>${i('right',16)}</button>`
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
    ${badge(v.total?'cart':'pin',v.total?'sky':'mint')}<span class="flex"><strong>${store(v.shop).name}</strong>
    <sub>${date(v.at)} · ${clock(v.at)} · ${rep(v.rep).name}</sub></span><strong>${v.total?money(v.total):'Visit'}</strong>${i('right',16)}</button>`).join('')||blank('No visits recorded.')
}
function profile(id:string) {
  const s=store(id), visits=historyOf(id)
  modal(s.name,`<div class="kicker">${i('pin',16)} ${s.area}, Jaipur · ${s.id}</div>
    <div class="info"><div><sub>Outstanding</sub><b>${money(s.due)}</b></div>
      <div><sub>Promised</sub><b>${money(promised(id))}</b></div>
      <div><sub>Uncommitted</sub><b>${money(s.due-promised(id))}</b></div></div>
    <p>${s.contact} · ${s.phone} · Sending disabled</p>
    <div class="callout"><strong>Next action</strong><p>${safe(visits[0]?.next||'Review shelf stock and pending orders.')}</p></div>
    <div class="section-head"><h3>Visit history</h3>${actionBtn(id)}</div>${visitRows(visits)}`)
}

function visitDetails(v:Visit) {
  modal('Visit details',`<button class="row" data-do="profile" data-id="${v.shop}">${badge('store',tone(v.shop))}
    <span class="flex"><strong>${store(v.shop).name}</strong><sub>${store(v.shop).area} · ${v.shop}</sub></span>${i('right')}</button>
    <p>${rep(v.rep).name} · ${date(v.at)} at ${clock(v.at)} IST</p>
    <h3>Discussion</h3><p>${safe(v.notes||'No notes recorded.')}</p>
    <h3>Order</h3>${v.lines.map(l=>`<div class="row"><div class="flex">${product(l.sku).name} · ${product(l.sku).pack}<sub>${l.qty} × ${money(l.price)} per carton</sub></div>${money(l.qty*l.price)}</div>`).join('')}
    <div class="section-head"><strong>${v.total?'Booked value':'No order placed'}</strong><b>${money(v.total)}</b></div>
    ${v.promised?`<div class="callout"><strong>${money(v.promised)} promised by ${date(dayStart(v.deadline),{day:'numeric',month:'short',year:'numeric'})}</strong><p>Outstanding balance remains ${money(store(v.shop).due)}.</p></div>`:''}
    ${v.next?`<h3>Next action</h3><p>${safe(v.next)}</p>`:''}
    ${v.alert?`<h3>Internal market alert</h3><p>${safe(v.alert)}</p>`:''}`)
}

function productRows(q='') {
  return db.products.filter(p=>(p.name+' '+p.pack+' '+p.id+' '+p.category).toLowerCase().includes(q.toLowerCase().trim()))
    .map(p=>`<div class="row">${badge('package',tone(p.id))}<div class="flex"><strong>${p.name} · ${p.pack}</strong><sub>${p.id} · ${p.category}</sub></div><strong>${money(p.price)}</strong></div>`).join('')||blank('No matching products.')
}

function logVisit(shopId:string) {
  const s=store(shopId)||own()[0]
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
  $('#total').textContent=money(sum(orderLines(),l=>product(l.sku).price*l.qty))
  $('#formError').textContent=''
}

dialog.addEventListener('submit',async e=>{
  e.preventDefault()
  const form=e.target as HTMLFormElement
  if(form.id!=='visitForm')return
  const save=form.querySelector('button[type="submit"]') as HTMLButtonElement
  if(save.disabled)return
  const shop=val('#outlet')
  const payload={id:form.dataset.uid,revision:db.revision,shop,rep:store(shop).rep,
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
  if(el.closest('#visitForm')) refreshForm()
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
    case 'voice':openNote(dialog,modal,db,repId,id);break
    case 'close': dialog.close(); break
    case 'filter': routeFilter=id;render();break
    case 'period': period=parseInt(id)||1;render();break
    case 'rep':
      modal('Switch field rep',db.reps.map(r=>`<button class="row" data-do="choose" data-id="${r.id}">${avatar(r.id)}
      <span class="flex"><strong>${r.name}</strong><sub>${[...new Set(db.stores.filter(s=>s.rep===r.id).map(s=>s.area))].join(' · ')}</sub></span>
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
    case 'alerts': modal('Needs attention','<h3>Overdue promises · all dates</h3>'+
      (db.visits.filter(v=>v.promised&&v.deadline<db.today).map(flagRow).join('')||blank('No overdue promises.'))+
      '<h3>Market alerts · all dates</h3>'+(db.visits.filter(v=>v.alert).map(flagRow).join('')||blank('No alerts.')));break
    case 'demo': modal('Demo settings',`<p>This local workspace uses fictional Jaipur stores, contacts, visit history and prices. No messages are sent.</p>
      <div class="info"><div><sub>Stores</sub><b>${db.stores.length}</b></div><div><sub>Products</sub><b>${db.products.length}</b></div><div><sub>Reps</sub><b>${db.reps.length}</b></div><div><sub>Visits</sub><b>${db.visits.length}</b></div></div>
      <p>Resetting removes all added demo visits and restores the original records relative to today.</p>
      ${smallBtn('askReset','Reset demo data','reset')}`); break
    case 'askReset': modal('Reset demo data?',`<p>All added demo orders, notes and promises will be removed from this laptop. This cannot be undone.</p>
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

async function refresh() {
  if(dialog.open || refreshPending || document.hidden)return
  refreshPending=true
  const previous=db
  try {
    const fresh=await request()
    if(dialog.open || db!==previous)return
    if(!db || db.revision!==fresh.revision || db.today!==fresh.today || db.visits.length!==fresh.visits.length){
      db=fresh;render()
    }
    document.body.classList.remove('disconnected')
  }catch {
    if(!db) app.innerHTML='<div class="splash">Cannot open the local demo. <button class="link" data-do="retry">Retry</button></div>'
    else document.body.classList.add('disconnected')
  }finally {refreshPending=false}
}
refresh()
window.setInterval(refresh,3000)
document.addEventListener('visibilitychange',refresh)
dialog.addEventListener('close',refresh)
