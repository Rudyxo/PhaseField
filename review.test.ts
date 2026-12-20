import { afterEach, beforeEach, expect, test } from 'bun:test'
import { DemoStore, InputError } from './database'
import { replay, validateDraft } from './extraction'
import { DAY, istDate } from './model'
import { inr, inrPaise, qtyError, resolveDate, storeCandidates, whatsappDraft } from './review'
import { launch } from './server'
import fixture from './sample-visit.json'

const now = Date.parse('2026-12-20T11:43:00+05:30')
let db: DemoStore
beforeEach(() => { db = new DemoStore(':memory:', now) })
afterEach(() => db.close())

// Tests read the new tables directly. The connection is private to the class in TypeScript only.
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
const visitCount = () => db.snapshot(now).visits.length

test('same draft id confirmed twice returns the first result and creates no duplicates', () => {
  const { draftId } = newDraft()
  const before = db.snapshot(now)
  const body = payload(draftId)
  const first = db.confirm(body, now)
  const second = db.confirm({ ...body, lines: [{ sku: 'SKU_01', qty: 3, unit: 'carton' }] }, now + 5000)
  expect(first.replayed).toBeFalse()
  expect(second.replayed).toBeTrue()
  expect({ ...second, replayed: false }).toEqual(first)
  expect(visitCount()).toBe(41)
  expect(sql('SELECT qty FROM lines WHERE visit=?', draftId)).toEqual([{ qty: 8 }])
  // Step 04 mirrors the seeded visits into these tables, so rows are counted for this visit only.
  const forVisit = (table: string) => sql('SELECT COUNT(*) n FROM ' + table + ' WHERE visit=?', draftId)[0].n as number
  expect([count('visit_extractions'), forVisit('payment_promises'), forVisit('follow_ups'), forVisit('manager_alerts')]).toEqual([1, 1, 1, 2])
  // The seeded mirror rows are untouched: 8 promises, 40 follow-ups and 6 alerts, plus this visit's rows.
  expect([count('payment_promises'), count('follow_ups'), count('manager_alerts')]).toEqual([9, 41, 8])
  const after = db.snapshot(now)
  for (const key of ['promises','followUps','alerts','locations'] as const)
    expect(after[key].filter(x=>x.visit!==draftId)).toEqual(before[key])
  expect(after.locations.filter(x=>x.visit===draftId)).toHaveLength(1)
})

test('a missing or unknown customer blocks confirmation and saves nothing', () => {
  const { draftId } = newDraft()
  expect(() => db.confirm(payload(draftId, { shop: '' }), now)).toThrow('Select the customer store')
  expect(() => db.confirm(payload(draftId, { shop: 'SHOP_99' }), now)).toThrow('does not exist')
  expect(visitCount()).toBe(40)
  expect(count('visit_extractions')).toBe(0)
})

test('Gupta General Store shows both localities, never auto-picks, and keeps the visiting rep', () => {
  const d = structuredClone(fixture.draft)
  const named = validateDraft({ ...d, customer: { ...d.customer, evidence: 'Gupta General Store' } }, db.snapshot(now), 'REP_01')
  expect(named.customer?.outletId).toBeNull()
  // Even if the model guesses the other store without the locality being spoken, it is not accepted.
  const guessed = validateDraft({ ...d, customer: { ...d.customer, outletId: 'SHOP_05' } }, db.snapshot(now), 'REP_01')
  expect(guessed.customer?.outletId).toBeNull()
  const options = storeCandidates('Gupta General Store', db.snapshot(now))
  expect(options.map(s => [s.id, s.area])).toEqual([['SHOP_03', 'Vaishali Nagar'], ['SHOP_05', 'Mansarovar']])
  expect(options[0].rep).not.toBe(options[1].rep)

  // REP_01 logs a visit at the store assigned to REP_02. The logging rep stays on the visit.
  const { draftId } = newDraft('REP_01')
  db.confirm(payload(draftId, { shop: 'SHOP_05', promises: [], followUps: [] }), now)
  const visit = db.snapshot(now).visits.find(v => v.id === draftId)!
  expect([visit.shop, visit.rep]).toEqual(['SHOP_05', 'REP_01'])
  expect(db.snapshot(now).stores.find(s => s.id === 'SHOP_05')!.rep).toBe('REP_02')
  expect(sql('SELECT rep FROM manager_alerts WHERE visit=?', draftId).every(r => r.rep === 'REP_01')).toBeTrue()
})

test('a customer correction from 10 to 8 books only 8 and keeps both excerpts', () => {
  const { result, draftId } = newDraft()
  const line = result.draft.orders[0]
  expect([line.previousQuantity, line.quantity]).toEqual([10, 8])
  expect(line.previousEvidence).toContain('das carton')
  expect(line.evidence).toContain('aath carton')
  const done = db.confirm(payload(draftId), now)
  expect(sql('SELECT sku, qty, price FROM lines WHERE visit=?', draftId)).toEqual([{ sku: 'SKU_01', qty: 8, price: 960 }])
  expect(done.orderPaise).toBe(768000)
  const original = JSON.parse(sql('SELECT original FROM visit_extractions WHERE draft_id=?', draftId)[0].original)
  expect(original.draft.orders[0]).toMatchObject({ quantity: 8, previousQuantity: 10 })
})

test('an explicit refusal is never a booked line and conflicting input is rejected', () => {
  const { draftId } = newDraft()
  expect(() => db.confirm(payload(draftId, { lines: [{ sku: 'SKU_02', qty: 5, unit: 'carton' }] }), now)).toThrow('declined and ordered')
  db.confirm(payload(draftId), now)
  expect(sql('SELECT sku FROM lines WHERE visit=?', draftId).map(r => r.sku)).toEqual(['SKU_01'])
  const final = JSON.parse(sql('SELECT final FROM visit_extractions WHERE draft_id=?', draftId)[0].final)
  expect(final.declined.map((x: { sku: string }) => x.sku)).toEqual(['SKU_02'])
  expect(db.snapshot(now).visits.find(v => v.id === draftId)!.total).toBe(7680)
})

test('a partial promise is not a payment and cannot exceed the uncommitted balance', () => {
  const { draftId } = newDraft()
  const done = db.confirm(payload(draftId), now)
  const store = db.snapshot(now).stores.find(s => s.id === 'SHOP_03')!
  expect(store.due).toBe(18000)
  expect(done.outstandingRupees).toBe(18000)
  expect(db.snapshot(now).visits.find(v => v.id === draftId)!.promised).toBe(10000)
  expect(sql('SELECT amount_paise, due_date FROM payment_promises WHERE visit=?', draftId)).toEqual([{ amount_paise: 1_000_000, due_date: '2026-12-25' }])
  const second = newDraft()
  const tooMuch = payload(second.draftId, { promises: [{ ...payload('x').promises[0], amount: 8001 }] })
  expect(() => db.confirm(tooMuch, now)).toThrow('exceeds the uncommitted balance')
})

test('invalid quantities are rejected with clear messages and never repaired silently', () => {
  const { draftId } = newDraft()
  for (const qty of [0, -1, 2.5, null, '8', NaN, Infinity, 1000])
    expect(() => db.confirm(payload(draftId, { lines: [{ sku: 'SKU_01', qty, unit: 'carton' }] }), now)).toThrow(InputError)
  expect(qtyError(0)).toContain('at least 1')
  expect(qtyError(-3)).toContain('negative')
  expect(qtyError(2.5)).toContain('whole number')
  expect(qtyError(null)).toContain('Enter a quantity')
  expect(qtyError('8')).toContain('must be a number')
  expect(qtyError(Infinity)).toContain('finite')
  expect(qtyError(8)).toBeNull()
  expect(visitCount()).toBe(40)
})

test('a visit with no order saves without an empty order', () => {
  const { draftId } = newDraft()
  const done = db.confirm(payload(draftId, { lines: [] }), now)
  expect(done.lineCount).toBe(0)
  expect(done.orderPaise).toBe(0)
  expect(sql('SELECT * FROM lines WHERE visit=?', draftId)).toHaveLength(0)
  expect(db.snapshot(now).visits.find(v => v.id === draftId)).toMatchObject({ total: 0, promised: 10000 })
  expect(done.whatsapp).not.toContain('Order confirmed')
})

test('unresolved products, duplicate lines and unsupported units block confirmation', () => {
  const { draftId } = newDraft()
  const line = { sku: 'SKU_01', qty: 1, unit: 'carton' }
  expect(() => db.confirm(payload(draftId, { lines: [{ ...line, sku: '' }] }), now)).toThrow('choose a product')
  expect(() => db.confirm(payload(draftId, { lines: [{ ...line, sku: 'SKU_66' }] }), now)).toThrow('unknown product')
  expect(() => db.confirm(payload(draftId, { lines: [line, line] }), now)).toThrow('twice')
  expect(() => db.confirm(payload(draftId, { lines: [{ ...line, unit: 'peti' }] }), now)).toThrow('not supported')
  expect(() => db.confirm(payload(draftId, { lines: [{ ...line, unit: 'pack' }] }), now)).toThrow('cartons')
  expect(() => db.confirm(payload(draftId, { lines: [{ ...line, unit: '' }] }), now)).toThrow('choose the unit')
  expect(visitCount()).toBe(40)
  expect(() => db.confirm(payload(draftId, { lines: [{ ...line, unit: 'Cartons' }] }), now)).not.toThrow()
})

test('explicit and relative dates resolve in IST from the visit date', () => {
  const visit = '2026-12-20' // a Sunday
  expect(resolveDate('tomorrow', visit)).toBe('2026-12-21')
  expect(resolveDate('Tomorrow.', visit)).toBe('2026-12-21')
  expect(resolveDate('in three days', visit)).toBe('2026-12-23')
  expect(resolveDate('in 3 days', visit)).toBe('2026-12-23')
  expect(resolveDate('day after tomorrow', visit)).toBe('2026-12-22')
  expect(resolveDate('aaj', visit)).toBe('2026-12-20')
  expect(resolveDate('Friday', visit)).toBe('2026-12-25')
  expect(resolveDate('Friday ko', visit)).toBe('2026-12-25')
  expect(resolveDate('Sunday', visit)).toBe('2026-12-27')
  expect(resolveDate('25 December', visit)).toBe('2026-12-25')
  expect(resolveDate('5 January', visit)).toBe('2027-01-05')
  expect(resolveDate('2026-12-24', visit)).toBe('2026-12-24')
  // The month rolls correctly across IST midnight and month ends.
  expect(resolveDate('tomorrow', '2026-12-31')).toBe('2027-01-01')
  expect(istDate(Date.parse('2026-12-20T23:59:00+05:30'))).toBe('2026-12-20')
})

test('vague or ambiguous wording stays unresolved and blocks a promise until a date is picked', () => {
  for (const text of ['soon', 'later', 'whenever possible', 'sometime next week', 'kal', 'parso', 'next Friday', '31 February', ''])
    expect(resolveDate(text, '2026-12-20')).toBeNull()
  const d = structuredClone(fixture.draft)
  d.transcript += ' Date confirm hone par jaldi.'
  d.commitments[0].dateText = 'jaldi'
  const result = validateDraft(d, db.snapshot(now), 'REP_01')
  expect(result.commitments[0].date).toBeNull()
  expect(result.questions.some(q => q.startsWith('When is'))).toBeTrue()
  const { draftId } = newDraft()
  expect(() => db.confirm(payload(draftId, { promises: [{ ...payload('x').promises[0], date: null, dateText: 'Friday' }] }), now)).toThrow('choose a date')
  expect(() => db.confirm(payload(draftId, { promises: [{ ...payload('x').promises[0], date: '2026-12-19' }] }), now)).toThrow('past')
})

test('the server recalculates totals from database prices and ignores client money', () => {
  const { draftId } = newDraft()
  const done = db.confirm(payload(draftId, {
    total: 1, orderPaise: 1, promisePaise: 1,
    lines: [{ sku: 'SKU_01', qty: 8, unit: 'carton', price: 1, amount: 1 }]
  }), now)
  expect(done.orderPaise).toBe(8 * 960 * 100)
  expect(Number.isInteger(done.orderPaise)).toBeTrue()
  expect(sql('SELECT price FROM lines WHERE visit=?', draftId)).toEqual([{ price: 960 }])
  expect(db.snapshot(now).stores.find(s => s.id === 'SHOP_03')!.due).toBe(18000)
  expect([inr(7680), inr(1234567), inrPaise(768000), inrPaise(1050)]).toEqual(['₹7,680', '₹12,34,567', '₹7,680', '₹10.50'])
})

test('a failure after the inserts rolls everything back and the retry still works', () => {
  const { draftId } = newDraft()
  const before = db.snapshot(now)
  expect(() => db.confirm(payload(draftId), now, () => { throw new Error('disk full') })).toThrow('disk full')
  expect(visitCount()).toBe(40)
  // Seeded visits are mirrored into these tables since Step 04, so check this visit's rows and the seeded totals.
  const forVisit = (table: string) => sql('SELECT COUNT(*) n FROM ' + table + ' WHERE visit=?', draftId)[0].n as number
  expect([count('visit_extractions'), forVisit('payment_promises'), forVisit('follow_ups'), forVisit('manager_alerts')]).toEqual([0, 0, 0, 0])
  expect([count('payment_promises'), count('follow_ups'), count('manager_alerts')]).toEqual([8, 40, 6])
  expect(sql('SELECT * FROM lines WHERE visit=?', draftId)).toHaveLength(0)
  expect(db.snapshot(now)).toEqual(before)
  expect(db.evidence(draftId)).toEqual({ai:false})
  const retry = db.confirm(payload(draftId), now)
  expect(retry.replayed).toBeFalse()
  expect(visitCount()).toBe(41)
  expect(['payment_promises','follow_ups','manager_alerts','visit_locations'].map(forVisit)).toEqual([1,1,2,1])
})

test('the WhatsApp draft contains only allowlisted customer-safe facts', () => {
  const { draftId } = newDraft()
  const done = db.confirm(payload(draftId, { notes: 'INTERNAL: owner is a credit risk. GPS 26.9126,75.7383. Confidence 0.4' }), now)
  for (const wanted of ['Gupta General Store', 'Parle-G', '8 cartons', '₹7,680', '₹10,000', '25 December 2026'])
    expect(done.whatsapp).toContain(wanted)
  for (const secret of ['Britannia', 'Frooti', 'Stock-out', 'Monaco', 'credit risk', 'GPS', '26.9126', 'Confidence', 'Manish', 'DEMO-003', 'Parle-G das rupaye', 'INTERNAL'])
    expect(done.whatsapp).not.toContain(secret)
  // Extra runtime fields can never leak, because the builder reads only the allowlisted ones.
  const leaky = whatsappDraft({
    store: 'Test Store', lines: [], totalPaise: 0, promises: [], followUpDate: null,
    notes: 'secret note', gps: '1,2', competitor: 'Britannia', transcript: 'raw words', confidence: 0.9
  } as any)
  for (const secret of ['secret note', '1,2', 'Britannia', 'raw words', '0.9']) expect(leaky).not.toContain(secret)
})

test('the original extraction is stored by the server and survives human edits', () => {
  const { result, draftId } = newDraft()
  const done = db.confirm(payload(draftId, {
    lines: [{ sku: 'SKU_01', qty: 6, unit: 'carton' }],
    original: { draft: { orders: [{ quantity: 999 }] } } // a client-supplied "original" is ignored
  }), now)
  const row = sql('SELECT original, final, result FROM visit_extractions WHERE draft_id=?', draftId)[0]
  expect(JSON.parse(row.original)).toEqual(result)
  expect(JSON.parse(row.original).draft.orders[0].quantity).toBe(8)
  expect(JSON.parse(row.final).lines[0].qty).toBe(6)
  expect(JSON.parse(row.result).orderPaise).toBe(6 * 960 * 100)
  expect(done.orderPaise).toBe(576000)
})

test('drafts the server never issued, other reps and fabricated evidence are refused', () => {
  const { draftId } = newDraft('REP_01')
  expect(() => db.confirm(payload(crypto.randomUUID()), now)).toThrow('expired')
  expect(() => db.confirm(payload(draftId, { rep: 'REP_02' }), now)).toThrow('different representative')
  expect(() => db.confirm(payload(draftId, { declined: [{ sku: 'SKU_02', name: 'Monaco', evidence: 'He said he hates Monaco' }] }), now)).toThrow('Evidence')
  expect(() => db.confirm(payload(draftId, { revision: 'stale' }), now)).toThrow('Demo changed')
  expect(visitCount()).toBe(40)
  // Clearing the evidence marks the field as a manual entry and is accepted.
  expect(() => db.confirm(payload(draftId, { declined: [{ sku: 'SKU_02', name: 'Monaco', evidence: '' }] }), now)).not.toThrow()
})

test('HTTP: draft id issued by the server, confirm twice returns one visit', async () => {
  const server = await launch(db, 0)
  try {
    const base = server.url.origin
    const draft = await (await fetch(base + '/api/drafts/sample?rep=REP_01')).json()
    expect(draft.draftId).toMatch(/^[a-f0-9-]{36}$/)
    const snapshot = await (await fetch(base + '/api/demo')).json()
    const date = istDate(Date.now() + 5 * DAY)
    const body = payload(draft.draftId, {
      revision: snapshot.revision,
      promises: [{ ...payload('x').promises[0], date }], followUps: []
    })
    const post = (input: unknown, origin = base) => fetch(base + '/api/visits/confirm', {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify(input)
    })
    expect((await post(body, 'https://example.org')).status).toBe(403)
    const first = await (await post(body)).json()
    const again = await post(body)
    const second = await again.json()
    expect(again.status).toBe(200)
    expect(first.result.replayed).toBeFalse()
    expect(second.result.replayed).toBeTrue()
    expect(second.result.visitId).toBe(first.result.visitId)
    expect(second.snapshot.visits).toHaveLength(41)
    expect((await post({ ...body, draftId: 'not-a-uuid' })).status).toBe(400)
  } finally { server.stop(true) }
})
