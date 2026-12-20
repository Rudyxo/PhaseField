import { afterEach, beforeEach, expect, test } from 'bun:test'
import { DemoStore, InputError } from './database'
import { replay } from './extraction'
import { actionQueue, corrections, evidenceItems, locationCoverage, managerMetrics, preVisitBrief } from './insight'
import { classifyLocation, haversine } from './location'
import { committedRupees } from './model'
import { launch } from './server'

const now = Date.parse('2026-12-20T11:43:00+05:30')
let db: DemoStore
beforeEach(() => { db = new DemoStore(':memory:', now) })
afterEach(() => db.close())

const sql = (query: string, ...args: unknown[]) => (db as any).db.query(query).all(...args) as any[]
const count = (table: string) => sql('SELECT COUNT(*) n FROM ' + table)[0].n as number
const newDraft = (rep = 'REP_01') => {
  const result = replay(db.snapshot(now))
  return { result, draftId: db.registerDraft(result, rep) }
}
const payload = (draftId: string, over: Record<string, unknown> = {}) => ({
  draftId, revision: db.snapshot(now).revision, rep: 'REP_01', shop: 'SHOP_03',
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
const confirmed = (over: Record<string, unknown> = {}) => {
  const { draftId, result } = newDraft()
  return { draftId, result, done: db.confirm(payload(draftId, over), now) }
}
const receipt = (promise: string, amount: unknown, id = crypto.randomUUID(), over: Record<string, unknown> = {}) =>
  db.recordReceipt({ receiptId: id, promise, amount, confirm: 'RECORD_DEMO_RECEIPT', revision: db.snapshot(now).revision, ...over }, now)
// SHOP_03 is registered at 26.9126, 75.7383. 0.001 degrees of latitude is about 111 m.
const reading = (dLat: number, over: Record<string, unknown> = {}) =>
  ({ lat: 26.9126 + dLat, lng: 75.7383, accuracy: 20, capturedAt: now, source: 'device', ...over })

test('the seeded flat columns are mirrored once into promises, follow-ups and alerts', () => {
  const s = db.snapshot(now)
  expect([s.promises.length, s.alerts.length, s.followUps.length]).toEqual([8, 6, 40])
  expect(managerMetrics(s, 1).overdue).toHaveLength(3)
  expect(s.promises.every(p => p.receivedPaise === 0 && p.remainingPaise === p.amountPaise)).toBeTrue()
  const reopened = JSON.stringify(db.snapshot(now))
  ;(db as any).backfill()
  expect(JSON.stringify(db.snapshot(now))).toBe(reopened)
})

test('a confirmed visit appears in manager, customer and brief data', () => {
  const before = managerMetrics(db.snapshot(now), 1)
  const { draftId } = confirmed()
  const s = db.snapshot(now)
  const after = managerMetrics(s, 1)
  expect(after.visits.length).toBe(before.visits.length + 1)
  expect(after.booked - before.booked).toBe(7680)
  expect(s.visits.find(v => v.id === draftId)).toMatchObject({ shop: 'SHOP_03', rep: 'REP_01' })
  expect(after.openPromises.length).toBe(before.openPromises.length + 1)
  expect(after.alerts.length).toBe(before.alerts.length + 2)
  expect(preVisitBrief(s, 'SHOP_03')!.last!.visit).toBe(draftId)
})

test('an unconfirmed draft never reaches business data and polling data is stable', () => {
  const before = JSON.stringify(db.snapshot(now))
  newDraft()
  newDraft('REP_02')
  expect(JSON.stringify(db.snapshot(now))).toBe(before)
  const s = db.snapshot(now)
  expect([s.visits.length, count('visit_extractions'), count('visit_locations')]).toEqual([40, 0, 0])
  expect(managerMetrics(s, 30).visits).toHaveLength(40)
})

test('the action queue has one entry per customer and groups related issues under the source visit', () => {
  const { draftId } = confirmed()
  const items = actionQueue(db.snapshot(now))
  expect(new Set(items.map(i => i.shop)).size).toBe(items.length)
  const gupta = items.filter(i => i.shop === 'SHOP_03')
  expect(gupta).toHaveLength(1)
  const kinds = gupta[0].issues.map(i => i.kind)
  expect(kinds).toEqual(expect.arrayContaining(['upcoming-promise', 'competitor', 'stock-out']))
  expect(gupta[0].issues.every(i => i.visit === draftId)).toBeTrue()
  for (const item of items) for (const field of ['label', 'detail', 'next', 'rep'] as const) expect(item.primary[field]).toBeTruthy()
  // Ranking is deterministic and descending.
  expect(items.map(i => i.score)).toEqual([...items.map(i => i.score)].sort((a, b) => b - a))
  expect(JSON.stringify(actionQueue(db.snapshot(now)))).toBe(JSON.stringify(items))
})

test('deep links use unique customer ids, so both Gupta General Stores stay distinct', () => {
  confirmed()
  const s = db.snapshot(now)
  const items = actionQueue(s)
  const gupta = items.filter(i => i.name === 'Gupta General Store')
  expect(gupta.map(i => [i.shop, i.area]).sort()).toEqual([['SHOP_03', 'Vaishali Nagar'], ['SHOP_05', 'Mansarovar']])
  for (const item of items) if (item.visit) expect(s.visits.find(v => v.id === item.visit)?.shop).toBe(item.shop)
  expect(preVisitBrief(s, 'SHOP_05')).toMatchObject({ area: 'Mansarovar', assignedRep: 'REP_02' })
  expect(preVisitBrief(s, 'SHOP_03')).toMatchObject({ area: 'Vaishali Nagar', assignedRep: 'REP_01' })
})

test('the customer timeline links the stored extraction, evidence and human corrections', () => {
  const { draftId } = confirmed({ lines: [{ sku: 'SKU_01', qty: 6, unit: 'carton' }] })
  const e = db.evidence(draftId)
  if (!e.ai) throw new Error('expected an AI-assisted record')
  expect(e.transcript).toContain('Vaishali Nagar')
  expect(e.original.orders[0]).toMatchObject({ quantity: 8, previousQuantity: 10 })
  expect(e.final.lines[0].qty).toBe(6)
  expect('location' in e.final).toBeFalse()
  expect(corrections(db.snapshot(now), e.original, e.final).join(' ')).toContain('Quantity edited for Parle-G · ₹10 pack: AI 8 → final 6')
  const labels = evidenceItems(e.original, e.final).map(i => i.label)
  expect(labels.some(l => l.startsWith('Earlier quantity'))).toBeTrue()
  expect(labels).toEqual(expect.arrayContaining(['Declined · Monaco ₹10', 'Payment promise', 'Competitor', 'Stock-out']))
  // Seeded visits have no transcript. No evidence is invented for them.
  expect(db.evidence('VISIT_01')).toEqual({ ai: false })
  expect(db.snapshot(now).ai).toEqual([draftId])
})

test('pre-visit briefs reflect the latest confirmed records', () => {
  const before = preVisitBrief(db.snapshot(now), 'SHOP_03')!
  expect(before.promises).toHaveLength(0)
  confirmed()
  const brief = preVisitBrief(db.snapshot(now), 'SHOP_03')!
  expect(brief.outstanding).toBe(18000)
  expect(brief.promises.map(p => p.remainingPaise)).toEqual([1_000_000])
  expect(brief.orders[0].summary).toBe('Parle-G ×8')
  expect(brief.competitors[0].detail).toContain('Britannia')
  expect(brief.stockOuts[0].detail).toContain('Frooti')
  expect(brief.followUps.some(f => f.dueDate === '2026-12-25')).toBeTrue()
  expect(brief.next.length).toBeGreaterThan(10)
})

test('partial receipts accumulate against one promise and never touch the original promise', () => {
  const { draftId } = confirmed()
  const promise = draftId + ':P1'
  const first = receipt(promise, 3000)
  expect([first.remainingPaise, first.status, first.outstandingRupees]).toEqual([700_000, 'partially fulfilled', 15000])
  const second = receipt(promise, 3000)
  expect([second.receivedPaise, second.remainingPaise, second.status, second.outstandingRupees]).toEqual([600_000, 400_000, 'partially fulfilled', 12000])
  const p = db.snapshot(now).promises.find(x => x.id === promise)!
  expect([p.amountPaise, p.receivedPaise, p.remainingPaise, p.receipts.length]).toEqual([1_000_000, 600_000, 400_000, 2])
  expect(sql('SELECT amount_paise FROM payment_promises WHERE id=?', promise)).toEqual([{ amount_paise: 1_000_000 }])
  expect(db.snapshot(now).visits.find(v => v.id === draftId)!.promised).toBe(10000)
})

test('a full receipt fulfils the promise and cannot be exceeded', () => {
  const { draftId } = confirmed()
  const promise = draftId + ':P1'
  const done = receipt(promise, 10000)
  expect([done.status, done.remainingPaise, done.outstandingRupees, done.demo]).toEqual(['fulfilled', 0, 8000, true])
  expect(() => receipt(promise, 1)).toThrow('exceeds the remaining promise')
  expect(db.snapshot(now).stores.find(s => s.id === 'SHOP_03')!.due).toBe(8000)
})

test('duplicate receipt retries are counted once', () => {
  const { draftId } = confirmed()
  const id = crypto.randomUUID()
  const first = receipt(draftId + ':P1', 4000, id)
  const again = receipt(draftId + ':P1', 4000, id)
  const different = receipt(draftId + ':P1', 9999, id) // same id with another amount still replays the original
  expect(first.replayed).toBeFalse()
  expect([again.replayed, different.replayed]).toEqual([true, true])
  expect({ ...again, replayed: false }).toEqual(first)
  expect(count('demo_receipts')).toBe(1)
  expect(db.snapshot(now).stores.find(s => s.id === 'SHOP_03')!.due).toBe(14000)
})

test('excess, invalid and unconfirmed receipts are rejected and change nothing', () => {
  const { draftId } = confirmed()
  const promise = draftId + ':P1'
  expect(() => receipt(promise, 10001)).toThrow('exceeds the remaining promise')
  for (const amount of [0, -5, 2.5, '100', null]) expect(() => receipt(promise, amount)).toThrow(InputError)
  expect(() => receipt(promise, 100, crypto.randomUUID(), { confirm: undefined })).toThrow('Confirm the simulated receipt')
  expect(() => receipt(promise, 100, 'not-a-uuid')).toThrow('Invalid receipt identifier')
  expect(() => receipt('missing:P1', 100)).toThrow('no longer exists')
  expect(() => receipt(promise, 100, crypto.randomUUID(), { revision: 'stale' })).toThrow('Demo changed')
  expect(count('demo_receipts')).toBe(0)
  expect(db.snapshot(now).stores.find(s => s.id === 'SHOP_03')!.due).toBe(18000)
})

test('a receipt cannot exceed the outstanding balance even if the promise is larger', () => {
  const { draftId } = confirmed()
  sql('UPDATE stores SET due=500 WHERE id=?', 'SHOP_03') // simulate an out-of-band balance reduction
  expect(() => receipt(draftId + ':P1', 600)).toThrow('exceeds the outstanding balance')
  expect(receipt(draftId + ':P1', 500).outstandingRupees).toBe(0)
})

test('promises, orders, outstanding balances and receipts stay separate concepts', () => {
  const { draftId } = confirmed()
  let s = db.snapshot(now)
  expect(s.stores.find(x => x.id === 'SHOP_03')!.due).toBe(18000)
  expect(committedRupees(s, 'SHOP_03')).toBe(10000)
  expect(s.visits.find(v => v.id === draftId)!.total).toBe(7680)
  expect(managerMetrics(s, 1).receiptPaise).toBe(0)
  receipt(draftId + ':P1', 4000)
  s = db.snapshot(now)
  expect(s.stores.find(x => x.id === 'SHOP_03')!.due).toBe(14000)
  expect(committedRupees(s, 'SHOP_03')).toBe(6000)
  expect(s.visits.find(v => v.id === draftId)!.total).toBe(7680)
  const m = managerMetrics(s, 1)
  expect([m.receiptPaise, m.receiptCount]).toEqual([400_000, 1])
  // The freed uncommitted balance is 14000 - 6000, so a new promise of 8000 fits and 8001 does not.
  const next = newDraft()
  expect(() => db.confirm(payload(next.draftId, { promises: [{ ...payload('x').promises[0], amount: 8001 }] }), now)).toThrow('exceeds the uncommitted balance')
})

test('location within 250 metres is classified near by the server', () => {
  const { draftId, done } = confirmed({ location: reading(0.001) })
  expect(done.location.status).toBe('near')
  expect(done.location.reason).toBe(`Device location was near the registered outlet (about ${Math.round(haversine(26.9136, 75.7383, 26.9126, 75.7383))} m away, ±20 m, radius 250 m).`)
  expect(done.location.reason).not.toContain('verified')
  const loc = db.snapshot(now).locations.find(l => l.visit === draftId)!
  expect([loc.status, loc.source]).toEqual(['near', 'device'])
  expect(locationCoverage(db.snapshot(now), db.snapshot(now).visits.filter(v => v.id === draftId))).toMatchObject({ total: 1, near: 1, outside: 0, unknown: 0, sample: 0 })
})

test('location beyond 250 metres is outside the radius and a client verdict is ignored', () => {
  const { done } = confirmed({ location: { ...reading(0.01), status: 'near', distanceM: 5, classification: 'near' } })
  expect(done.location.status).toBe('outside')
  expect(done.location.reason).toContain('outside the 250 m radius')
})

test('denied or unavailable location is Unknown and the visit still confirms', () => {
  const { draftId, done } = confirmed()
  expect(done.location).toMatchObject({ status: 'unknown', source: null })
  expect(done.location.reason).toContain('No location was captured')
  expect(db.snapshot(now).visits.some(v => v.id === draftId)).toBeTrue()
  expect(classifyLocation(null, { lat: 26.9, lng: 75.7 }, now).status).toBe('unknown')
  const bad = { ...reading(0), lat: NaN } as any
  expect(classifyLocation(bad, { lat: 26.9126, lng: 75.7383 }, now).status).toBe('unknown')
  expect(classifyLocation(reading(0) as any, { lat: 0, lng: 0 }, now).reason).toContain('no registered coordinates')
  // Seeded visits have no capture, and neither does the visit confirmed above without a location.
  // All 41 stay in the coverage denominator as Unknown (40 seeded + 1 confirmed).
  const s = db.snapshot(now)
  expect(locationCoverage(s, s.visits)).toMatchObject({ total: 41, unknown: 41, near: 0, outside: 0, sample: 0 })
})

test('stale, inaccurate and boundary readings are Unknown', () => {
  const outlet = { lat: 26.9126, lng: 75.7383 }
  const stale = classifyLocation(reading(0.0005, { capturedAt: now - 6 * 60_000 }) as any, outlet, now)
  const coarse = classifyLocation(reading(0.0005, { accuracy: 150 }) as any, outlet, now)
  const future = classifyLocation(reading(0.0005, { capturedAt: now + 10 * 60_000 }) as any, outlet, now)
  const boundary = classifyLocation(reading(0.0021, { accuracy: 50 }) as any, outlet, now)
  for (const r of [stale, coarse, future, boundary]) expect(r.status).toBe('unknown')
  expect(stale.reason).toContain('stale')
  expect(coarse.reason).toContain('too imprecise')
  expect(boundary.reason).toContain('boundary')
  expect(classifyLocation(reading(0.0005, { capturedAt: now - 4 * 60_000 }) as any, outlet, now).status).toBe('near')
  const { done } = confirmed({ location: reading(0.001, { accuracy: 500 }) })
  expect(done.location.status).toBe('unknown')
})

test('sample coordinates are labelled and never counted as device GPS', () => {
  const { draftId, done } = confirmed({ location: reading(0.0004, { accuracy: 15, source: 'sample' }) })
  expect(done.location.source).toBe('sample')
  expect(done.location.reason).toContain('Sample coordinates (fictional, not device GPS)')
  const s = db.snapshot(now)
  expect(s.locations.find(l => l.visit === draftId)!.source).toBe('sample')
  expect(locationCoverage(s, s.visits.filter(v => v.id === draftId))).toMatchObject({ total: 1, sample: 1, near: 0, outside: 0, unknown: 0 })
  expect(() => db.confirm(payload(newDraft().draftId, { location: { ...reading(0), source: 'gps-verified' } }), now)).toThrow('Invalid location source')
})

test('raw coordinates stay out of the snapshot, the WhatsApp draft and the Gemini prompt data', () => {
  const { done } = confirmed({ location: reading(0.00137, { lat: 26.91397 }) })
  expect(JSON.stringify(db.snapshot(now))).not.toContain('26.91397')
  for (const leak of ['26.91397', 'near the registered outlet', 'Device location', 'meeting']) expect(done.whatsapp).not.toContain(leak)
  expect(sql('SELECT lat FROM visit_locations')[0].lat).toBe(26.91397)
})

test('demo reset restores the exact seed state and clears every Step 04 table', () => {
  const fresh = new DemoStore(':memory:', now)
  try {
    const { draftId } = confirmed({ location: reading(0.001) })
    receipt(draftId + ':P1', 4000)
    db.recordReceipt({ receiptId: crypto.randomUUID(), promise: sql('SELECT id FROM payment_promises WHERE id NOT LIKE ?', draftId + '%')[0].id,
      amount: 1000, confirm: 'RECORD_DEMO_RECEIPT', revision: db.snapshot(now).revision }, now)
    expect([count('demo_receipts'), count('visit_locations'), count('visit_extractions')]).toEqual([2, 1, 1])
    db.reset(now)
    for (const table of ['demo_receipts', 'visit_locations', 'visit_extractions']) expect(count(table)).toBe(0)
    const a = db.snapshot(now), b = fresh.snapshot(now)
    expect({ ...a, revision: '' }).toEqual({ ...b, revision: '' })
    expect(a.revision).not.toBe(b.revision)
    expect([a.visits.length, a.promises.length, a.alerts.length, a.followUps.length]).toEqual([40, 8, 6, 40])
    expect(a.stores.find(s => s.id === 'SHOP_03')!.due).toBe(18000)
  } finally { fresh.close() }
})

test('demo reset invalidates old drafts and old confirmations', () => {
  const { draftId } = newDraft()
  const stale = payload(draftId)
  db.reset(now)
  expect(() => db.confirm(stale, now)).toThrow('Demo changed')
  expect(() => db.confirm(payload(draftId), now)).toThrow('expired')
  expect(db.snapshot(now).visits).toHaveLength(40)
  // A receipt id used before the reset is free again, because its record was removed with the demo data.
  expect(count('demo_receipts')).toBe(0)
})

test('Step 03 behaviour is unchanged: idempotent confirmation and a customer-safe WhatsApp draft', () => {
  const { draftId } = newDraft()
  const body = payload(draftId, { location: reading(0.001) })
  const first = db.confirm(body, now)
  const second = db.confirm(body, now + 1000)
  expect(second.replayed).toBeTrue()
  expect({ ...second, replayed: false }).toEqual(first)
  expect(db.snapshot(now).visits).toHaveLength(41)
  for (const wanted of ['Gupta General Store', 'Parle-G', '8 cartons', '₹7,680', '₹10,000'])
    expect(first.whatsapp).toContain(wanted)
  for (const secret of ['Britannia', 'Frooti', 'Monaco', 'Manish', 'GPS', 'registered outlet'])
    expect(first.whatsapp).not.toContain(secret)
})

test('HTTP: receipts are same-origin, idempotent and visible to every screen through the shared snapshot', async () => {
  const server = await launch(db, 0)
  try {
    const base = server.url.origin
    const draft = await (await fetch(base + '/api/drafts/sample?rep=REP_01')).json()
    const snap = async () => await (await fetch(base + '/api/demo')).json()
    const post = (path: string, input: unknown, origin = base) => fetch(base + path, {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    const body = payload(draft.draftId, { revision: (await snap()).revision, followUps: [],
      promises: [{ ...payload('x').promises[0], date: new Date(Date.now() + 5 * 86400000 + 19800000).toISOString().slice(0, 10) }] })
    expect((await post('/api/visits/confirm', body)).status).toBe(200)
    const seen = await snap()
    expect(seen.visits).toHaveLength(41)
    expect(seen.promises.some((p: any) => p.id === draft.draftId + ':P1')).toBeTrue()

    const evidence = await (await fetch(base + '/api/visits/' + draft.draftId + '/evidence')).json()
    expect(evidence.ai).toBeTrue()
    expect(evidence.transcript).toContain('Gupta General Store')
    expect((await (await fetch(base + '/api/visits/VISIT_01/evidence')).json()).ai).toBeFalse()
    expect((await fetch(base + '/api/visits/..%2Fserver.ts/evidence')).status).toBe(404)

    const input = { receiptId: crypto.randomUUID(), promise: draft.draftId + ':P1', amount: 2500, confirm: 'RECORD_DEMO_RECEIPT', revision: seen.revision }
    expect((await post('/api/receipts', input, 'https://example.org')).status).toBe(403)
    const first = await (await post('/api/receipts', input)).json()
    const replay = await (await post('/api/receipts', input)).json()
    expect([first.result.replayed, replay.result.replayed]).toEqual([false, true])
    expect(replay.snapshot.stores.find((s: any) => s.id === 'SHOP_03').due).toBe(15500)
    expect((await post('/api/receipts', { ...input, receiptId: crypto.randomUUID(), amount: 99999 })).status).toBe(400)
    expect((await snap()).promises.find((p: any) => p.id === draft.draftId + ':P1').receivedPaise).toBe(250_000)
  } finally { server.stop(true) }
})
