import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DemoStore, InputError } from './database'
import { validateDraft, DraftError } from './extraction'
import { managerMetrics } from './insight'
import { duplicateOutlets, normalizePayload, suggestProducts } from './review'
import { reviewMarkup } from './review-ui'
import { launch } from './server'
import { rehearsal } from './master-rehearsal'
import type { Store } from './model'

const now=Date.parse('2026-12-20T12:20:00+05:30')
const rep='REP_01'
const newName='Amber Lane Foods'
const existing='Mehta Kirana'
const balance='Reported old balance ₹3,200'
const outlet={name:newName,area:'Sindhi Camp',city:'Jaipur',phone:'+91 90000 00001'}
const known={name:'Parle-G ₹10',skuId:'SKU_01',quantity:8,unit:'carton',evidence:'8 cartons Parle-G ₹10',previousQuantity:null,previousEvidence:null}
const unknown={...known,name:'Nova Pear 250 ml',skuId:null,quantity:5,unit:'cartons',evidence:'5 cartons Nova Pear 250 ml'}
const line={sku:'SKU_01',qty:8,unit:'carton',source:0}
const request={source:1,kind:'unmapped',name:'Nova Pear 250 ml',qty:5,unit:'cartons',brand:'Nova',notes:'Check supply'}
const product={name:'Nova Pear',pack:'250 ml',price:'10.09',unit:'carton',brand:'Nova',category:'Beverages'}
let db:DemoStore
beforeEach(()=>{db=new DemoStore(':memory:',now)})
afterEach(()=>db.close())
function draft(name=existing,orders: (typeof known | typeof unknown)[]=[known,unknown]){
  const fresh=name===newName
  const transcript=[name,...orders.map(o=>o.evidence),...(fresh?[balance]:[])].join('. ')
  const value={transcript,discussion:'Asked about stock',balanceEvidence:fresh?balance:null,
    customer:{name,outletId:null,evidence:name},orders,declined:[],competitorSignals:[],stockOuts:[],
    commitments:[],nextActions:[],questions:[]}
  return {source:'text' as const,asOf:new Date(now).toISOString(),model:null,draft:validateDraft(value,db.snapshot(now),rep)}
}
function form(fresh=false, onlyUnknown=false){
  const result=draft(fresh?newName:existing,onlyUnknown?[unknown]:[known,unknown])
  return {draftId:db.registerDraft(result,rep),rep,revision:db.snapshot(now).revision,
    shop:fresh?'':'SHOP_09',outlet:fresh?outlet:undefined,notes:'',promises:[],followUps:[],declined:[],alerts:[],
    lines:onlyUnknown?[]:[line],requests:[{...request,source:onlyUnknown?0:1}]}
}
function decision(id:string,action:string,extra={}){
  return {id,action,revision:db.snapshot(now).revision,confirm:'DEMO_MANAGER_REVIEW',...extra}
}

test('unique evidence can resolve an existing outlet even outside the rep territory',()=>{
  expect(draft().draft.customer?.outletId).toBe('SHOP_09')
  expect(draft().draft.orders.map(o=>o.skuId)).toEqual(['SKU_01',null])
  expect(suggestProducts('Parle G',db.snapshot()).map(x=>x.id)).toEqual(['SKU_01','SKU_09'])
  expect(suggestProducts('Froti',db.snapshot())[0].id).toBe('SKU_17')
  expect(suggestProducts('PG',db.snapshot())).toHaveLength(2)
})
test('ambiguous Gupta requires a locality choice and cannot use a forged registration instead',()=>{
  const d=draft('Gupta General Store')
  const html=reviewMarkup(d,db.snapshot(),rep)
  expect(d.draft.customer?.outletId).toBeNull()
  expect(html).toContain('Choose the outlet by locality')
  expect(html).not.toContain('Register new outlet')
  const f={...form(true),draftId:db.registerDraft(d,rep)}
  expect(()=>db.confirm(f,now)).toThrow('locality')
  expect(db.confirm({...f,outlet:undefined,shop:'SHOP_05'},now).shopId).toBe('SHOP_05')
  expect(db.snapshot().stores).toHaveLength(20)
})
test('draft registration, review and cancellation leave every business table unchanged',()=>{
  const before=db.snapshot(now)
  const html=reviewMarkup(draft(newName),before,rep)
  expect(html).toContain('Outlet not found in your customer database.')
  expect(html).toContain('Product not found in catalogue.')
  expect(html).toContain('Register new outlet')
  normalizePayload(form(true))
  expect(db.snapshot(now)).toEqual(before)
})
test('new outlet has one first visit, visiting rep, zero due, unverified observations and no payment history',()=>{
  const f=form(true)
  for(const patch of [{city:''},{name:'  '},{area:''},{phone:'junk'}])
    expect(()=>db.confirm({...f,outlet:{...outlet,...patch}},now)).toThrow(InputError)
  expect(()=>db.confirm({...f,promises:[{amount:1,date:'2026-12-21'}]},now)).toThrow('new outlet')
  const done=db.confirm({...f,outlet:{...outlet,name:'  Amber   Lane Foods ',rep:'REP_04',due:3200,creditLimit:5000,
    contact:'Art',address:'Lane 1',category:'Kirana',balanceNote:'Check ledger'},
    followUps:[{detail:'Verify address'}],alerts:[{kind:'stock-out',detail:'Check Frooti'}]},now)
  const s=db.snapshot(now)
  expect(s.stores.find(o=>o.id===done.shopId)).toMatchObject({rep,name:newName,due:0,verification:'pending',city:'Jaipur',
    firstVisit:f.draftId,balanceEvidence:balance,balanceNote:'Check ledger',address:'Lane 1',category:'Kirana',contact:'Art'})
  expect(s.visits.filter(v=>v.shop===done.shopId)).toHaveLength(1)
  expect(s.promises.some(p=>p.shop===done.shopId)).toBeFalse()
  expect(s.followUps.some(p=>p.shop===done.shopId)).toBeTrue()
  expect(s.alerts.some(p=>p.shop===done.shopId)).toBeTrue()
  expect(done.whatsapp).not.toContain('3,200')
  const before=db.evidence(f.draftId)
  db.reviewMaster(decision(done.shopId,'verify'),now)
  expect(db.snapshot().stores.find(o=>o.id===done.shopId)).toMatchObject({verification:'verified',due:0})
  expect(db.evidence(f.draftId)).toEqual(before)
})
test('duplicate phone and normalized name/locality blocked, related names require explicit review',()=>{
  const f=form(true)
  const first=db.confirm(f,now)
  const next=form(true)
  for(const patch of [{phone:'9000000001',name:'Another'},{phone:'',name:'AMBER-Lane FOODS',area:'sindhi  camp'}])
    expect(()=>db.confirm({...next,outlet:{...outlet,...patch}},now)).toThrow('duplicate')
  const separate={...next,outlet:{...outlet,area:'Another locality',phone:''}}
  expect(duplicateOutlets(normalizePayload(separate).outlet!,db.snapshot())[0].store.id).toBe(first.shopId)
  expect(()=>db.confirm(separate,now)).toThrow('Review')
  expect(db.confirm({...separate,outlet:{...separate.outlet,reviewed:[first.shopId]}},now).shopId).not.toBe(first.shopId)
})
test('failure after all inserts rolls back customer, visit, order, evidence and request, then retry works',()=>{
  const f=form(true), before=db.snapshot(now)
  expect(()=>db.confirm(f,now,()=>{throw Error('late failure')})).toThrow('late failure')
  expect(db.snapshot(now)).toEqual(before)
  expect(db.evidence(f.draftId)).toEqual({ai:false})
  expect(db.confirm(f,now).newOutlet).toBeTrue()
})
test('two confirmations share one customer, visit and request and cannot switch outlet',()=>{
  const f=form(true), first=db.confirm(f,now)
  expect(db.confirm(f,now)).toEqual({...first,replayed:true})
  expect(()=>db.confirm({...f,outlet:{...outlet,name:'Elsewhere'}},now)).toThrow('different')
  const s=db.snapshot()
  expect([s.stores.length,s.visits.length,s.requests.length]).toEqual([21,41,1])
})
test('only consented accurate device readings become private references after verification',()=>{
  const f=form(true), location={source:'device',lat:26.9781123,lng:75.7651234,accuracy:12,capturedAt:now}
  const opted={...f,outlet:{...outlet,useGPS:true}}
  expect(()=>db.confirm(opted,now)).toThrow('Capture device')
  expect(()=>db.confirm({...opted,location:{...location,accuracy:101}},now)).toThrow('accurate')
  const first=db.confirm({...opted,location},now)
  expect(first.location.status).toBe('unknown')
  db.reviewMaster(decision(first.shopId,'verify'),now)
  const second=db.confirm({...form(),shop:first.shopId,location},now)
  expect(second.location.status).toBe('near')
  expect(JSON.stringify([db.snapshot(),db.evidence(f.draftId)])).not.toContain('26.9781123')
})
test('wrong valid Gemini ID and unclear pack are demoted, fake evidence is rejected',()=>{
  const wrong=draft(existing,[{...unknown,skuId:'SKU_17'}])
  expect(wrong.draft.orders[0].skuId).toBeNull()
  expect(draft(existing,[{...known,name:'Parle-G',evidence:'8 cartons Parle-G'}]).draft.orders[0].skuId).toBeNull()
  expect(()=>validateDraft({...wrong.draft,balanceEvidence:'made up'},db.snapshot(),rep)).toThrow(DraftError)
})
test('unresolved sources need explicit handling. No invented SKU or double disposition',()=>{
  const f=form()
  expect(()=>db.confirm({...f,requests:[]},now)).toThrow('Resolve')
  expect(()=>db.confirm({...f,requests:[],lines:[line,{...line,source:1,sku:'FAKE'}]},now)).toThrow('unknown')
  expect(()=>db.confirm({...f,removed:[1]},now)).toThrow('repeated')
  expect(()=>db.confirm({...f,requests:[{...request,qty:-2}]},now)).toThrow('positive')
  expect(db.confirm({...f,requests:[],removed:[1]},now).orderPaise).toBe(768000)
  expect(db.snapshot().requests).toHaveLength(0)
})
test('mixed order keeps eight cartons at ₹960, linked evidence, corrected name and reported unit separate',()=>{
  const f=form(), before=db.snapshot(now)
  const result=db.confirm({...f,requests:[{...request,name:'Nova Pear 250ml',unit:'peti',price:999,sku:'SKU_04',originalName:'fake',evidence:'fake'}]},now)
  const s=db.snapshot(now)
  expect(result.orderPaise).toBe(768000)
  expect(managerMetrics(s,1).booked-managerMetrics(before,1).booked).toBe(7680)
  expect(s.requests[0]).toMatchObject({visit:f.draftId,rep,shop:'SHOP_09',originalName:unknown.name,name:'Nova Pear 250ml',unit:'peti',qty:5,
    evidence:unknown.evidence,sku:null,status:'pending'})
  expect(s.products).toEqual(before.products)
  expect(s.stores).toEqual(before.stores)
  expect(result.whatsapp).toContain('₹7,680')
  expect(result.whatsapp).not.toContain('Nova')
})
test('unknown-only visit without quantity or unit is a no-order visit, with no WhatsApp claim',()=>{
  const f=form(false,true)
  const r=db.confirm({...f,requests:[{...f.requests[0],qty:null,unit:''}]},now)
  expect(r.lineCount).toBe(0)
  expect(r.orderPaise).toBe(0)
  expect(db.snapshot(now).requests[0]).toMatchObject({qty:null,unit:''})
  expect(r.whatsapp).not.toMatch(/order|Nova|available|deliver/i)
})
test('competitor observation creates internal intelligence without a sale, SKU or customer disclosure',()=>{
  const f=form(false,true)
  const r=db.confirm({...f,requests:[{...f.requests[0],kind:'competitor',notes:'Rival offers more margin'}]},now)
  const s=db.snapshot(now)
  expect(s.alerts.find(a=>a.visit===r.visitId)?.detail).toContain('Rival')
  expect(s.requests[0].status).toBe('competitor')
  expect([s.products.length,r.orderPaise]).toEqual([30,0])
  expect(r.whatsapp).not.toMatch(/Rival|margin|Nova/i)
})
test('mapping a request requires a valid SKU and never rewrites its source sale',()=>{
  db.confirm(form(),now)
  const s=db.snapshot(now), id=s.requests[0].id
  expect(()=>db.reviewMaster(decision(id,'mapped',{sku:'FAKE'}))).toThrow('SKU')
  db.reviewMaster(decision(id,'mapped',{sku:'SKU_17'}))
  expect(db.snapshot(now).requests[0]).toMatchObject({status:'mapped',sku:'SKU_17'})
  expect(()=>db.reviewMaster(decision(id,'added',product))).toThrow('pending')
  expect(db.snapshot(now).visits).toEqual(s.visits)
})
test('manager sets integer paise, later explicit sale uses exact price while historic requests stay unbooked',()=>{
  db.confirm(form(false,true),now)
  const s=db.snapshot(now), id=s.requests[0].id
  for (const patch of [{price:'0'},{price:'1.234'},{price:'-10'},{price:'1e3'},{unit:'bag'},{name:''},{name:'Parle-G',pack:'₹10 pack'}])
    expect(()=>db.reviewMaster(decision(id,'added',{...product,...patch}))).toThrow(InputError)
  db.reviewMaster(decision(id,'added',product),now)
  const after=db.snapshot(now), sku=after.requests[0].sku!
  expect(after.products.find(p=>p.id===sku)).toMatchObject({pricePaise:1009,brand:'Nova',unit:'carton'})
  expect(after.visits).toEqual(s.visits)
  const f=form(false,true)
  const r=db.confirm({...f,requests:[],lines:[{sku,source:0,qty:3,unit:'carton',price:1}]},now)
  expect(r.orderPaise).toBe(3027)
  expect(r.whatsapp).toContain('₹30.27')
  expect(db.snapshot(now).visits[0].total).toBe(30.27)
})
test('rejecting or classifying a request changes demand only and retains original evidence',()=>{
  for(const action of ['rejected','competitor']){
    const f=form(false,true)
    db.confirm(f,now)
    const s=db.snapshot(now), original=db.evidence(f.draftId)
    db.reviewMaster(decision(s.requests.at(-1)!.id,action))
    expect(db.snapshot(now).requests.at(-1)!.status).toBe(action)
    expect(db.evidence(f.draftId)).toEqual(original)
    expect(db.snapshot(now).visits).toEqual(s.visits)
    expect(db.snapshot().alerts.some(a=>a.visit===f.draftId)).toBe(action==='competitor')
  }
})
test('manager route checks local origin, demo action, revision and explicit confirmation',async()=>{
  db.confirm(form(),now)
  const server=await launch(db,0)
  try{
    const base=server.url.origin
    const send=(input:unknown,origin=base,role='demo-manager')=>fetch(base+'/api/manager/review',{method:'POST',
      headers:{origin,'Content-Type':'application/json','X-PhaseField':role},body:JSON.stringify(input)})
    const act=decision(db.snapshot().requests[0].id,'rejected')
    expect((await send(act,'https://other.invalid')).status).toBe(403)
    expect((await send(act,base,'draft')).status).toBe(403)
    expect((await send({...act,revision:'old'})).status).toBe(400)
    expect((await send({...act,confirm:''})).status).toBe(400)
    expect((await send(act)).status).toBe(200)
  }finally{server.stop(true)}
})
test('restart retains new records and decisions, reset clears demo additions and expires stale drafts only',()=>{
  const dir=mkdtempSync(join(tmpdir(),'pf-master-')), file=join(dir,'demo.sqlite')
  const protectedDb=new Database(join(dir,'live.sqlite'))
  protectedDb.exec("CREATE TABLE customers (name TEXT); INSERT INTO customers VALUES ('Protected')")
  db.close()
  db=new DemoStore(file,now)
  try {
    const f=form(true), first=db.confirm(f,now)
    db.reviewMaster(decision(first.shopId,'verify'),now)
    db.reviewMaster(decision(db.snapshot().requests[0].id,'added',product),now)
    db.confirm(form(false,true),now)
    const s=db.snapshot(now)
    db.close()
    db=new DemoStore(file,now)
    expect(db.snapshot(now)).toEqual(s)
    expect(db.confirm(f,now).replayed).toBeTrue()
    const stale=form(true)
    db.reset(now)
    expect(()=>db.confirm(stale,now)).toThrow('changed')
    expect(()=>db.confirm({...stale,revision:db.snapshot().revision},now)).toThrow('expired')
    const after=db.snapshot(now)
    expect([after.stores.length,after.products.length,after.requests.length,after.visits.length]).toEqual([20,30,0,40])
    expect(protectedDb.query('SELECT * FROM customers').get()).toEqual({name:'Protected'})
  }finally{
    db.close()
    protectedDb.close()
    db=new DemoStore(':memory:',now)
    rmSync(dir,{recursive:true,force:true})
  }
})
test('pre-expansion tables upgrade in place and keep whole-rupee history',()=>{
  const dir=mkdtempSync(join(tmpdir(),'pf-upgrade-')),file=join(dir,'legacy.sqlite')
  const old=new Database(file)
  old.exec(`CREATE TABLE demo_meta(revision TEXT PRIMARY KEY);
    INSERT INTO demo_meta VALUES ('prior-demo');
    CREATE TABLE products(id TEXT PRIMARY KEY,name TEXT,pack TEXT,category TEXT,price INTEGER CHECK(price>0));
    INSERT INTO products VALUES ('PRIVATE_SKU','Earlier product','10 g','Snack',123);
    CREATE TABLE lines(visit TEXT,sku TEXT,qty INTEGER,price INTEGER,PRIMARY KEY(visit,sku));
    CREATE TABLE visits(id TEXT PRIMARY KEY,shop TEXT,rep TEXT,at INTEGER,notes TEXT,next TEXT,promised INTEGER,deadline TEXT,alert TEXT);
    INSERT INTO visits VALUES ('PAST','SHOP_01','REP_01',123,'prior note','',0,'','');
    INSERT INTO lines VALUES ('PAST','PRIVATE_SKU',2,123);`)
  old.close()
  const upgraded=new DemoStore(file,now)
  try {
    const s=upgraded.snapshot(now)
    expect(s.revision).toBe('prior-demo')
    expect(s.products[0].price).toBe(123)
    expect(s.visits[0]).toMatchObject({notes:'prior note',total:246})
    expect(s.requests).toEqual([])
  } finally {
    upgraded.close()
    rmSync(dir,{recursive:true,force:true})
  }
})
test('three sample journeys through the actual HTTP routes and shared manager snapshot',async()=>{
  const server=await launch(db,0,{key:'',model:''},rehearsal)
  try {
    const base=server.url.origin
    const get=async(path:string)=>(await fetch(base+path)).json()
    const post=async(input:unknown)=>fetch(base+'/api/visits/confirm',{method:'POST',headers:{origin:base,'Content-Type':'application/json'},body:JSON.stringify(input)})
    const start=await get('/api/demo')
    const a=await get('/api/drafts/sample?rep=REP_01')
    const body={rep,draftId:a.draftId,revision:start.revision,shop:'',outlet,lines:[line],requests:[],alerts:[],declined:[],promises:[],followUps:[],notes:'QA'}
    const replies=await Promise.all([post(body),post(body)])
    const confirmed=await Promise.all(replies.map(res=>res.json()))
    expect(confirmed.map(d=>d.result.replayed).sort()).toEqual([false,true])
    const first=await get('/api/demo')
    expect(first.stores.find((s:Store)=>s.firstVisit===a.draftId)).toMatchObject({due:0,name:newName,verification:'pending'})
    const b=await get('/api/drafts/sample?rep=REP_02')
    const mixed={...body,draftId:b.draftId,rep:'REP_02',outlet:undefined,shop:b.draft.customer.outletId}
    expect((await post(mixed)).status).toBe(400)
    const {result,snapshot}=await (await post({...mixed,requests:[request]})).json()
    expect(result.orderPaise).toBe(768000)
    expect(snapshot.requests[0]).toMatchObject({rep:'REP_02',name:unknown.name,shop:'SHOP_09',status:'pending',qty:5})
    expect(managerMetrics(snapshot,1).booked-managerMetrics(first,1).booked).toBe(7680)
    const c=await get('/api/drafts/sample?rep=REP_03')
    expect(c.draft.customer.outletId).toBeNull()
    const ambiguous={...body,draftId:c.draftId,rep:'REP_03',outlet:undefined,lines:[]}
    expect((await post(ambiguous)).status).toBe(400)
    expect((await post({...ambiguous,outlet})).status).toBe(400)
    expect((await get('/api/demo')).stores.length).toBe(21)
    expect((await post({...ambiguous,shop:'SHOP_05'})).status).toBe(200)
    const end=await get('/api/demo')
    expect([end.stores.length,end.visits.length,end.requests.length]).toEqual([21,43,1])
  }finally{server.stop(true)}
})
