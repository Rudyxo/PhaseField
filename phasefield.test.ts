import { test, expect, beforeEach, afterEach } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { DemoStore, InputError } from './database'
import { DAY, dayStart, istDate, orderTotal, sum } from './model'
import { launch } from './server'

const now = Date.parse('2026-12-20T11:43:00+05:30')
let db: DemoStore
beforeEach(()=>{db = new DemoStore(':memory:',now)})
afterEach(()=>db.close())

function draft() {
  return { id:crypto.randomUUID(), revision:db.snapshot().revision, rep:'REP_01', shop:'SHOP_03',
    lines:[{sku:'SKU_01',qty:8,price:1}], promised:10000, deadline:'2026-12-25',
    notes:'Eight cartons confirmed.',next:'Check UPI on Friday.',alert:'Britannia offering 5% extra margin' }
}
test('Jaipur fixtures and exact catalog entries',()=>{
  const s=db.snapshot(now)
  expect([s.stores.length,s.products.length,s.reps.length,s.visits.length]).toEqual([20,30,5,40])
  expect(s.stores.filter(r=>r.name==='Gupta General Store').map(r=>r.area)).toEqual(['Vaishali Nagar','Mansarovar'])
  expect(s.stores.find(r=>r.id==='SHOP_03')).toMatchObject({due:18000,area:'Vaishali Nagar',name:'Gupta General Store'})
  expect(s.stores.some(r=>r.name==='Mehta Kirana' && r.area==='Raja Park')).toBeTrue()
  expect(s.visits.filter(v=>v.shop==='SHOP_03'&&v.promised>0)).toHaveLength(0)
  expect(s.products[0]).toMatchObject({id:'SKU_01',price:960,name:'Parle-G',pack:'₹10 pack'})
  expect(s.products[1]).toMatchObject({id:'SKU_02',price:840,name:'Monaco',pack:'₹10 pack'})
  expect(s.stores.every(r=>r.phone.startsWith('DEMO-'))).toBeTrue()
})
test('every seed visit has a valid assigned rep, recent date, linked products and consistent balances',()=>{
  const s=db.snapshot(now)
  for (const v of s.visits) {
    expect(s.stores.find(o=>o.id===v.shop)?.rep).toBe(v.rep)
    expect(v.at<=now && v.at>now-9*DAY).toBeTrue()
    expect(v.total).toBe(orderTotal(v.lines))
    for (const line of v.lines) expect(line.price).toBe(s.products.find(p=>p.id===line.sku)?.price)
    if (v.promised) expect(v.deadline>=istDate(v.at)).toBeTrue()
  }
  for(const o of s.stores){
    const visits=s.visits.filter(v=>v.shop===o.id)
    expect(visits.length).toBe(2)
    expect(sum(visits,v=>v.promised)).toBeLessThanOrEqual(o.due)
  }
})
test('midnight in Jaipur is the date boundary and never creates future visits',()=>{
  const midnight=dayStart('2026-12-21')
  expect(istDate(midnight-1)).toBe('2026-12-20')
  expect(istDate(midnight)).toBe('2026-12-21')
  db.reset(midnight)
  expect(db.snapshot(midnight).visits.every(v=>v.at<=midnight)).toBeTrue()
})
test('order price comes from SQLite, duplicate confirmation is safe, promised money is not a receipt',()=>{
  const visit=draft()
  const before=sum(db.snapshot(now).visits,v=>v.total)
  db.record(visit,now)
  db.record(visit,now)
  const s=db.snapshot(now)
  expect(s.visits).toHaveLength(41)
  expect(s.visits[0].total).toBe(7680)
  expect(sum(s.visits,v=>v.total)-before).toBe(7680)
  expect(s.stores[2].due).toBe(18000)
  expect(s.stores[2].due-s.visits[0].promised).toBe(8000)
  expect(()=>db.record(draft(),now)).toThrow(InputError)
})
test('invalid inputs leave the original data untouched',()=>{
  const visit=draft()
  for(const patch of [{shop:'SHOP_99'},{rep:'REP_02'},{promised:20000},{promised:-1},{deadline:'2026-12-19'},
    {deadline:'2027-02-30'},{lines:[{sku:'SKU_66',qty:1}]},{lines:[...visit.lines,...visit.lines]},
    {lines:[{sku:'SKU_01',qty:0.5}]},{notes:'',promised:0,lines:[]}]) {
    expect(()=>db.record({...visit,...patch},now)).toThrow(InputError)
  }
  expect(db.snapshot().visits.length).toBe(40)
})
test('a discussion without an order saves with zero booked value',()=>{
  db.record({...draft(),lines:[],promised:0},now)
  expect(db.snapshot().visits[0]).toMatchObject({total:0,promised:0,deadline:''})
})
test('SQLite survives reopening and a demo reset is isolated and invalidates old drafts',()=>{
  const temp=mkdtempSync(join(tmpdir(),'phasefield-test-'))
  const file=join(temp,'demo.sqlite')
  let persistent=new DemoStore(file,now)
  try {
    const visit={...draft(),revision:persistent.snapshot().revision}
    persistent.record(visit,now)
    persistent.close()
    persistent=new DemoStore(file,now+DAY)
    expect(persistent.snapshot().visits).toHaveLength(41)
    db.reset(now)
    expect(persistent.snapshot().visits).toHaveLength(41)
    persistent.reset(now+DAY)
    expect(persistent.snapshot().visits).toHaveLength(40)
    expect(()=>persistent.record(visit,now+DAY)).toThrow(InputError)
  } finally {
    persistent.close()
    rmSync(temp,{recursive:true,force:true})
  }
})
test('HTTP serves all routes, local assets, JSON and only allowlisted resources',async()=>{
  const server=await launch(db,0)
  try {
    for(const route of ['/rep','/manager','/customers','/client.js','/style.css','/mark.svg','/jaipur.svg','/api/demo']){
      const r=await fetch(new URL(route,server.url))
      expect(r.status).toBe(200)
      expect((await r.text()).length).toBeGreaterThan(100)
    }
    for(const hidden of ['/.env','/data/demo.sqlite','/.git/config','/server.ts'])
      expect((await fetch(new URL(hidden,server.url))).status).toBe(404)
  }finally {server.stop(true)}
})
test('browser bundle produces each initial view with the real server snapshot',async()=>{
  const server=await launch(db,0)
  try {
    const js=await (await fetch(new URL('/client.js',server.url))).text()
    for (const [pathname,label] of [['/rep','Record visit'],['/manager','Team performance'],['/customers','Mehta Kirana']]){
      const app={innerHTML:'',addEventListener(){}}
      const document={querySelector:()=>app,addEventListener(){},body:{classList:{remove(){}}}}
      const window={setInterval(){}}
      const location={pathname}
      const sessionStorage={getItem:()=>null}
      // Run the actual bundle with a minimal document surface. No synthetic browser events.
      const fetchState=async()=>Response.json(db.snapshot(now))
      runInNewContext(js,{document,window,location,sessionStorage,fetch:fetchState})
      await Bun.sleep(10)
      expect(app.innerHTML).toContain(label)
      expect(app.innerHTML).toContain('aria-current="page"')
      expect(app.innerHTML).not.toContain('undefined')
    }
  } finally {server.stop(true)}
})
test('HTTP writes require local origin and an explicit reset',async()=>{
  const server=await launch(db,0)
  try {
    const post=(path:string,input:unknown,origin=server.url.origin)=>fetch(new URL('/api/demo/'+path,server.url),{
      method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(input)
    })
    const item={...draft(),deadline:istDate(Date.now()+DAY)}
    expect((await post('visits',item,'https://example.org')).status).toBe(403)
    expect((await (await post('visits',item)).json()).visits.length).toBe(41)
    expect((await post('reset',{})).status).toBe(400)
    expect((await (await post('reset',{confirm:'RESET_DEMO',revision:item.revision})).json()).visits.length).toBe(40)
  } finally {server.stop(true)}
})
