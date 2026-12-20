// Step 06 QA regression tests. Only scenarios that no earlier test file covers.
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DemoStore } from './database'
import { replay, validateDraft, providerError } from './extraction'
import { managerMetrics, actionQueue, preVisitBrief, paymentSettled } from './insight'
import { coverageHtml, visitBodyHtml, promisesHtml } from './ops-ui'
import { evidenceSpan, resolveDate } from './review'
import { classifyLocation } from './location'
import sample from './sample-visit.json'
import { DAY, istDate } from './model'
import { reviewMarkup } from './review-ui'
import { launch } from './server'

const now = Date.parse('2026-12-20T11:43:00+05:30')
let db: DemoStore
beforeEach(() => { db = new DemoStore(':memory:', now) })
afterEach(() => db.close())

const payload = (draftId: string, revision: string, over: Record<string, unknown> = {}) => ({
  draftId, revision, rep: 'REP_01', shop: 'SHOP_03',
  notes: 'The buyer revised Parle-G to eight cartons.',
  lines: [{ sku: 'SKU_01', qty: 8, unit: 'carton' }],
  declined: [{ sku: 'SKU_02', name: 'Monaco ₹10', evidence: 'Monaco das wala abhi nahi chahiye' }],
  promises: [{ person: 'Manish ji', action: 'Pay by UPI', amount: 10000, date: '2026-12-25', dateText: 'Friday', evidence: 'Manish ji Friday ko das hazaar UPI karenge' }],
  followUps: [{ detail: 'Follow up on the payment on Friday', date: '2026-12-25', dateText: 'Friday', evidence: 'Friday ko payment follow-up karna hai' }],
  alerts: [
    { kind: 'competitor', detail: 'Britannia offered 5% extra margin', evidence: 'Britannia paanch percent extra margin de raha hai' },
    { kind: 'stock-out', detail: 'Stock-out on Frooti 200 ml', evidence: 'Frooti 200 ml khatam hai' }
  ],
  ...over
})

test('confirmed visits, promises, receipts, evidence and location survive a restart, and a receipt retry still replays', () => {
  const dir = mkdtempSync(join(tmpdir(), 'phasefield-step6-'))
  const file = join(dir, 'demo.sqlite')
  let store = new DemoStore(file, now)
  try {
    const draftId = store.registerDraft(replay(store.snapshot(now)), 'REP_01')
    store.confirm(payload(draftId, store.snapshot(now).revision,
      { location: { lat: 26.913, lng: 75.7383, accuracy: 20, capturedAt: now, source: 'device' } }), now)
    const receiptId = crypto.randomUUID()
    const receipt = { receiptId, promise: draftId + ':P1', amount: 4000, confirm: 'RECORD_DEMO_RECEIPT' }
    store.recordReceipt({ ...receipt, revision: store.snapshot(now).revision }, now)
    const before = JSON.stringify(store.snapshot(now))
    const evidence = JSON.stringify(store.evidence(draftId))
    store.close()

    store = new DemoStore(file, now)
    expect(JSON.stringify(store.snapshot(now))).toBe(before)
    expect(JSON.stringify(store.evidence(draftId))).toBe(evidence)
    const s = store.snapshot(now)
    expect(s.visits).toHaveLength(41)
    expect(s.stores.find(x => x.id === 'SHOP_03')!.due).toBe(14000)
    expect(s.promises.find(p => p.id === draftId + ':P1')).toMatchObject({ amountPaise: 1_000_000, receivedPaise: 400_000, remainingPaise: 600_000 })
    expect(s.locations.find(l => l.visit === draftId)).toMatchObject({ source: 'device', status: 'near' })
    // The same receipt id after a restart is a replay, so the balance is not reduced a second time.
    const again = store.recordReceipt({ ...receipt, revision: s.revision }, now)
    expect(again.replayed).toBeTrue()
    expect(store.snapshot(now).stores.find(x => x.id === 'SHOP_03')!.due).toBe(14000)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('overdue classification follows the IST calendar day, not the UTC day', () => {
  // Seeded promises are due 19 Dec (3), 21 Dec (4) and 23 Dec (1) when the demo is seeded on 20 Dec.
  const lateOn21 = Date.parse('2026-12-21T23:50:00+05:30')   // 18:20 UTC on 21 Dec
  const earlyOn22 = Date.parse('2026-12-22T00:10:00+05:30')  // 18:40 UTC on 21 Dec, already 22 Dec in Jaipur
  expect(new Date(earlyOn22).toISOString().slice(0, 10)).toBe('2026-12-21')
  const a = db.snapshot(lateOn21), b = db.snapshot(earlyOn22)
  expect([a.today, b.today]).toEqual(['2026-12-21', '2026-12-22'])
  expect(managerMetrics(a, 1).overdue).toHaveLength(3)
  expect(managerMetrics(b, 1).overdue).toHaveLength(7)
  expect(b.promises.filter(p => p.status === 'overdue')).toHaveLength(7)
})

test('HTTP: a cancelled or stale reset changes nothing and a confirmed reset invalidates old drafts and receipts', async () => {
  const server = await launch(db, 0)
  try {
    const base = server.url.origin
    const get = async (path: string) => (await fetch(base + path)).json()
    const post = (path: string, input: unknown) => fetch(base + path, {
      method: 'POST', headers: { origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    const draft = await get('/api/drafts/sample?rep=REP_01')
    const first = await get('/api/demo')
    const dueDate = istDate(Date.now() + 5 * DAY)
    const body = payload(draft.draftId, first.revision, { followUps: [],
      promises: [{ ...payload('x', 'x').promises[0], date: dueDate }] })
    expect((await post('/api/visits/confirm', body)).status).toBe(200)
    const confirmed = await get('/api/demo')
    const receipt = { receiptId: crypto.randomUUID(), promise: draft.draftId + ':P1', amount: 1000,
      confirm: 'RECORD_DEMO_RECEIPT', revision: confirmed.revision }
    expect((await post('/api/receipts', receipt)).status).toBe(200)
    const beforeReset = JSON.stringify(await get('/api/demo'))

    // Cancel is simply not sending the request. A missing or wrong confirmation and a stale revision are refused.
    expect((await post('/api/demo/reset', { confirm: 'RESET', revision: confirmed.revision })).status).toBe(400)
    expect((await post('/api/demo/reset', { confirm: 'RESET_DEMO', revision: 'stale' })).status).toBe(400)
    expect(JSON.stringify(await get('/api/demo'))).toBe(beforeReset)

    const reset = await post('/api/demo/reset', { confirm: 'RESET_DEMO', revision: confirmed.revision })
    expect(reset.status).toBe(200)
    const after = await reset.json()
    expect(after.visits).toHaveLength(40)
    expect(after.revision).not.toBe(confirmed.revision)
    expect(after.promises.some((p: any) => p.id === draft.draftId + ':P1')).toBeFalse()
    expect(after.stores.find((s: any) => s.id === 'SHOP_03').due).toBe(18000)

    // Stale requests from before the reset can no longer create or change anything.
    expect((await post('/api/visits/confirm', body)).status).toBe(400)
    expect((await post('/api/receipts', { ...receipt, receiptId: crypto.randomUUID() })).status).toBe(400)
    expect((await get('/api/demo')).visits).toHaveLength(40)
  } finally { server.stop(true) }
})

test('HTTP: two simultaneous confirmations of one draft create exactly one visit', async () => {
  const server = await launch(db, 0)
  try {
    const base = server.url.origin
    const draft = await (await fetch(base + '/api/drafts/sample?rep=REP_01')).json()
    const snap = await (await fetch(base + '/api/demo')).json()
    const body = payload(draft.draftId, snap.revision, { followUps: [],
      promises: [{ ...payload('x', 'x').promises[0], date: istDate(Date.now() + 5 * DAY) }] })
    const send = () => fetch(base + '/api/visits/confirm', {
      method: 'POST', headers: { origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const [a, b] = await Promise.all([send(), send()])
    expect([a.status, b.status]).toEqual([200, 200])
    const results = [(await a.json()).result, (await b.json()).result]
    expect(results.map(r => r.replayed).sort()).toEqual([false, true])
    expect(results[0].visitId).toBe(results[1].visitId)
    const after = await (await fetch(base + '/api/demo')).json()
    expect(after.visits).toHaveLength(41)
    expect(after.promises.filter((p: any) => p.visit === draft.draftId)).toHaveLength(1)
  } finally { server.stop(true) }
})

test('the sample review screen is labelled as a replay and keeps identity, correction, money and location privacy visible', () => {
  const s = db.snapshot(now)
  const html = reviewMarkup(replay(s), s, 'REP_01')
  expect(html).toContain('Sample replay · No API call')
  expect(html).not.toContain('Live Gemini')
  for (const wanted of ['Vaishali Nagar', 'Mansarovar', 'Superseded', '8 cartons', 'Final booked value', 'Promises are not payments',
    'not sent to Gemini', 'Skip location'])
    expect(html).toContain(wanted)
  // Registered outlet coordinates never reach the review markup, and nothing is captured before a person opts in.
  expect(html).not.toContain('26.9126')
  expect(html).not.toContain('75.7383')
})

test('the Step 05 stylesheet is served and linked, and sensitive files stay hidden', async () => {
  const server = await launch(db, 0)
  try {
    const css = await fetch(new URL('/polish.css', server.url))
    expect(css.status).toBe(200)
    expect(css.headers.get('content-type') ?? '').toContain('css')
    expect(await (await fetch(new URL('/rep', server.url))).text()).toContain('/polish.css')
    for (const hidden of ['/.env', '/.env.local', '/.env.example', '/.git/config','/.git/HEAD','/data/demo.sqlite',
      '/data/demo.sqlite-wal','/data/rehearsal.sqlite','/check-gemini.ts','/server.ts','/step6.test.ts','/test-results.txt','/test-run.log'])
      expect((await fetch(new URL(hidden, server.url))).status).toBe(404)
  } finally { server.stop(true) }
})

test('a valid but conflicting AI store ID cannot preselect a customer, and both Gupta stores require locality', () => {
  const s = db.snapshot(now)
  const match = (evidence: string, outletId: string) => {
    const result = validateDraft({...sample.draft, transcript:sample.draft.transcript+' '+evidence,
      customer:{name:'Gupta General Store',outletId,evidence}},s,'REP_01',undefined,sample.asOf)
    return result.customer?.outletId
  }
  for (const id of ['SHOP_03','SHOP_05','SHOP_01']) expect(match('Gupta General Store',id)).toBeNull()
  expect(match('Mansarovar Gupta General Store','SHOP_05')).toBe('SHOP_05')
  expect(match('Mansarovar Gupta General Store','SHOP_03')).toBeNull()
  expect(match('Vaishali Nagar or Mansarovar Gupta General Store','SHOP_03')).toBeNull()
  expect(match('Vaishali Nagar wale Gupta General Store','SHOP_03')).toBe('SHOP_03')
  const text = 'Went to Gupta,  General Store today'
  const [a,b] = evidenceSpan(text,'gupta general store')!
  expect(text.slice(a,b)).toBe('Gupta,  General Store')
  expect(evidenceSpan(text,'Mehta')).toBeNull()
})

test('server blocks removed refusals, forged declined SKUs and a second overcommitted sample', () => {
  const s = db.snapshot(now)
  const id = db.registerDraft(replay(s),'REP_01')
  const p = payload(id,s.revision)
  expect(()=>db.confirm({...p,declined:[],lines:[{sku:'SKU_02',qty:4,unit:'carton'}]},now)).toThrow('declined')
  expect(()=>db.confirm({...p,declined:[{...p.declined[0],sku:'SKU_99'}]},now)).toThrow('Unknown')
  expect(db.snapshot(now)).toEqual(s)
  db.confirm(p,now)
  expect(()=>db.confirm({...p,rep:'REP_02'},now)).toThrow('different')
  expect(()=>db.confirm({...p,shop:'SHOP_05'},now)).toThrow('different')
  const next = db.registerDraft(replay(s),'REP_01')
  expect(()=>db.confirm(payload(next,s.revision),now)).toThrow('₹8,000')
  expect(db.snapshot(now).visits.length).toBe(s.visits.length+1)
})

test('payment-only follow-up closes after full settlement without hiding independent work or rewriting history', () => {
  const s = db.snapshot(now)
  const id = db.registerDraft(replay(s),'REP_01')
  const p = payload(id,s.revision)
  const other = {...p.followUps[0], detail:'Follow up on the payment and check shelf stock',evidence:''}
  db.confirm({...p,followUps:[...p.followUps,other]},now)
  const pay = (amount:number)=>db.recordReceipt({receiptId:crypto.randomUUID(),confirm:'RECORD_DEMO_RECEIPT',
    amount,promise:id+':P1',revision:s.revision},now)
  pay(3000)
  const partial=db.snapshot(now)
  expect(managerMetrics(partial,1).followUps.filter(f=>f.visit===id)).toHaveLength(2)
  expect(partial.stores[2].due).toBe(15000)
  expect(partial.promises.find(p=>p.visit===id)?.status).toBe('partially fulfilled')
  pay(7000)
  const paid=db.snapshot(now+3*DAY)
  expect(paid.stores[2].due).toBe(8000)
  expect(paid.visits.find(v=>v.id===id)?.total).toBe(7680)
  expect(paid.followUps.filter(f=>f.visit===id).map(f=>paymentSettled(paid,f))).toEqual([true,false])
  expect(managerMetrics(paid,7).followUps.filter(f=>f.visit===id).map(f=>f.detail)).toEqual([other.detail])
  expect(preVisitBrief(paid,'SHOP_03')!.followUps.filter(f=>f.visit===id).map(f=>f.detail)).toEqual([other.detail])
  expect(actionQueue(paid).find(x=>x.shop==='SHOP_03')?.issues.filter(i=>i.kind.includes('followup') && i.visit===id)).toHaveLength(1)
  expect(visitBodyHtml(paid,paid.visits.find(v=>v.id===id)!)).toContain('Closed · promise fulfilled')
  expect(promisesHtml(partial,'SHOP_03',id)).not.toContain('Record demo receipt')
})

test('two independent promises under one visit stay visible and only one is fulfilled', () => {
  const s = db.snapshot(now)
  const id = db.registerDraft(replay(s),'REP_01')
  const p = payload(id,s.revision)
  db.confirm({...p,lines:[],promises:[...p.promises,{...p.promises[0],amount:5000,date:'2026-12-22',evidence:'',dateText:''}]},now)
  const before = db.snapshot(now)
  expect(actionQueue(before).find(x=>x.shop==='SHOP_03')?.issues.filter(i=>i.kind.includes('promise'))).toHaveLength(2)
  const receipt = {receiptId:crypto.randomUUID(),amount:5000,confirm:'RECORD_DEMO_RECEIPT',promise:id+':P2',revision:s.revision}
  db.recordReceipt(receipt,now)
  expect(()=>db.recordReceipt({...receipt,promise:id+':P1'},now)).toThrow('different')
  const after=db.snapshot(now)
  expect(managerMetrics(after,1).booked).toBe(managerMetrics(s,1).booked)
  expect(after.promises.filter(x=>x.visit===id).map(x=>x.remainingPaise)).toEqual([1000000,0])
  expect(managerMetrics(after,1).followUps.filter(f=>f.visit===id)).toHaveLength(1)
})

test('IST resolution requires clear future language and honors explicit dates and ambiguous weekdays', () => {
  const day = '2026-12-20'
  expect(resolveDate('kal',day,'kal UPI karenge')).toBe('2026-12-21')
  expect(resolveDate('parso',day,'parso denge')).toBe('2026-12-22')
  expect(resolveDate('teen din baad',day)).toBe('2026-12-23')
  for (const vague of ['kal','parso','jaldi','next Friday','31/02/2027']) expect(resolveDate(vague,day)).toBeNull()
  expect(resolveDate('Friday',day,'next Friday')).toBeNull()
  expect(resolveDate('kal',day,'kal payment kiya tha')).toBeNull()
  expect(resolveDate('25/12/2026',day)).toBe('2026-12-25')
  expect(resolveDate('Friday',day)).toBe('2026-12-25')
  const d = structuredClone(sample.draft)
  d.transcript+=' Monday stock check.'
  d.commitments[0].dateText='Monday'
  expect(validateDraft(d,db.snapshot(now),'REP_01',undefined,sample.asOf).commitments[0].date).toBeNull()
})

test('location boundary uses unrounded distances, and unknown coverage avoids suggesting zero attendance', () => {
  const shop = {lat:26.9126,lng:75.7383}
  const reading = (metres:number)=>({...shop,lat:shop.lat+metres/6371008.8*180/Math.PI,accuracy:20,capturedAt:now,source:'device' as const})
  expect(classifyLocation(reading(230.25),shop,now).status).toBe('unknown')
  expect(classifyLocation(reading(229.99),shop,now).status).toBe('near')
  expect(classifyLocation(reading(270.25),shop,now).status).toBe('outside')
  const html = coverageHtml(db.snapshot(now),1)
  expect(html).toContain('No location data')
  expect(html).not.toContain('0%')
})

test('structured seed totals and all three dashboard periods reconcile to the underlying visit rows', () => {
  const s=db.snapshot(now)
  for(const [rows,source] of [[s.promises,'promised'],[s.followUps,'next'],[s.alerts,'alert']] as const){
    expect(rows.map(r=>r.visit).sort()).toEqual(s.visits.filter(v=>v[source]).map(v=>v.id).sort())
  }
  for(const days of [1,7,30]){
    const m=managerMetrics(s,days)
    const visits=s.visits.filter(v=>istDate(v.at)>=istDate(now-(days-1)*DAY))
    expect(m.visits).toEqual(visits)
    expect(m.outlets).toBe(new Set(visits.map(v=>v.shop)).size)
    expect(m.booked).toBe(visits.flatMap(v=>v.lines).reduce((a,l)=>a+l.qty*l.price,0))
    expect(m.alerts.length).toBe(visits.filter(v=>v.alert).length)
    expect(m.openPaise).toBe(s.visits.reduce((a,v)=>a+v.promised*100,0))
    expect(m.coverage.unknown).toBe(visits.length)
  }
})

test('HTTP: concurrent confirmations for different draft IDs cannot overpromise, and overlapping receipt retries deduct only once', async () => {
  const server = await launch(db,0)
  try {
    const base = server.url.origin
    const get = async (path:string)=>(await fetch(base+path)).json()
    const post = (path:string,data:unknown)=>fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(data)})
    const s = await get('/api/demo')
    const drafts = await Promise.all([get('/api/drafts/sample'),get('/api/drafts/sample')])
    const date = istDate(Date.now()+5*DAY)
    const replies = await Promise.all(drafts.map(d=>post('/api/visits/confirm',payload(d.draftId,s.revision,
      {followUps:[],promises:[{...payload('x','x').promises[0],date}]}))))
    expect(replies.map(r=>r.status).sort()).toEqual([200,400])
    const {result} = await replies.find(r=>r.ok)!.json()
    const receipt = {receiptId:crypto.randomUUID(),promise:result.visitId+':P1',amount:3000,revision:s.revision,confirm:'RECORD_DEMO_RECEIPT'}
    const data = await Promise.all(Array.from({length:5},async()=> (await post('/api/receipts',receipt)).json()))
    expect(data.map(d=>d.result.replayed).sort()).toEqual([false,true,true,true,true])
    const after = await get('/api/demo')
    expect(after.visits.length).toBe(s.visits.length+1)
    expect(after.stores.find((x:any)=>x.id==='SHOP_03').due).toBe(15000)
    expect(after.promises.find((x:any)=>x.id===receipt.promise).receipts).toHaveLength(1)
  }finally{server.stop(true)}
})

test('sanitized service errors distinguish transient HTTP status, timeout, access, invalid request and quota', () => {
  expect(providerError(503).message).toContain('HTTP 503')
  expect([429,401,400,504,404].map(s=>providerError(s).code)).toEqual(['quota','access','rejected','timeout','model'])
})

test('two separate Bun server processes preserve confirmed IDs, receipts and evidence but expire unsaved drafts', async () => {
  // A throwaway copy avoids loading the working .env or opening the laptop demo.
  const dir = mkdtempSync(join(tmpdir(),'phasefield-server-'))
  let child: ReturnType<typeof Bun.spawn> | undefined
  let base = ''
  const start = async () => {
    const proc = Bun.spawn([process.execPath,'server.ts'],{
      cwd: dir,env:{...process.env,PORT:'0',GEMINI_API_KEY:'',PHASEFIELD_REHEARSAL:'0'},stdout:'pipe',stderr:'pipe'
    })
    child = proc
    let log = ''
    for await (const chunk of proc.stdout) {
      log += new TextDecoder().decode(chunk)
      if (log.includes('reps,')) break
    }
    const url = log.match(/http:\/\/127\.0\.0\.1:\d+/)
    if (!url) throw new Error('The isolated test server did not start.')
    base = url[0]
    return proc.pid
  }
  const stop = async () => {
    if (!child) return
    child.kill()
    await child.exited
    child = undefined
  }
  const get = async (path:string)=>(await fetch(base+path,{signal:AbortSignal.timeout(3000)})).json()
  const post = async (path:string,body:unknown)=>(await fetch(base+path,{signal:AbortSignal.timeout(3000),
    method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(body)})).json()
  try {
    for (const name of ['server','database','extraction','draft-model','client','voice','model','seed','location','review','review-ui','insight','icons','ops-ui'])
      copyFileSync(join(import.meta.dir,name+'.ts'),join(dir,name+'.ts'))
    for (const name of ['index.html','sample-visit.json','package.json']) copyFileSync(join(import.meta.dir,name),join(dir,name))
    const firstPid = await start()
    const {revision} = await get('/api/demo')
    const {draftId} = await get('/api/drafts/sample')
    const unused = await get('/api/drafts/sample')
    const date = istDate(Date.now()+5*DAY)
    const data = payload(draftId,revision,{followUps:[],promises:[{...payload('','').promises[0],date}]})
    const receipt = {receiptId:crypto.randomUUID(),revision,confirm:'RECORD_DEMO_RECEIPT',promise:draftId+':P1',amount:3000}
    expect((await post('/api/visits/confirm',data)).result.replayed).toBeFalse()
    expect((await post('/api/receipts',receipt)).result.replayed).toBeFalse()
    const before = await get('/api/demo')
    await stop()
    expect(await start()).not.toBe(firstPid)
    expect(await get('/api/demo')).toEqual(before)
    expect((await get('/api/visits/'+draftId+'/evidence')).original.transcript).toBe(sample.draft.transcript)
    expect((await post('/api/visits/confirm',data)).result.replayed).toBeTrue()
    expect((await post('/api/receipts',receipt)).result.replayed).toBeTrue()
    expect((await post('/api/visits/confirm',{...data,draftId:unused.draftId})).error).toContain('expired')
    expect(await get('/api/demo')).toEqual(before)
  } finally {
    await stop()
    rmSync(dir,{recursive:true,force:true})
  }
},15000)
