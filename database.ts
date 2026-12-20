import { Database } from 'bun:sqlite'
import { demoVisits, products, reps, stores } from './seed'
import { committedRupees, dayStart, istDate, orderTotal, promiseStatus, sum, type AlertView, type FollowUpView, type LocationView, type Product, type PromiseStatus, type PromiseView, type Rep, type Snapshot, type Store, type Visit } from './model'

import { InputError, CARTON, normalizePayload, reviewErrors, paise, normalized, whatsappDraft, inr, inrPaise, type SafeSummary } from './review'
import { classifyLocation } from './location'
import type { DraftResult } from './draft-model'
export { InputError }

export interface ConfirmResult {
  visitId: string; replayed: boolean; shopId: string; storeName: string; rep: string
  orderPaise: number; promisePaise: number; outstandingRupees: number
  lineCount: number; declinedCount: number; whatsapp: string
  location: { status: string; reason: string; source: string | null }
}
export interface ReceiptResult {
  receiptId: string; replayed: boolean; promiseId: string; shopId: string; storeName: string
  amountPaise: number; receivedPaise: number; remainingPaise: number; status: PromiseStatus
  outstandingRupees: number; demo: true
}
function check(condition: unknown, error: string): asserts condition {
  if (!condition) throw new InputError(error)
}
function fields(input: unknown): Record<string, unknown> {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Invalid form.')
  return input as Record<string, unknown>
}
function text(value: unknown, limit: number) {
  check(typeof value === 'string' && value.trim().length <= limit, 'Invalid text or length.')
  return value.trim()
}

// This connection only contains the sandbox dataset. No reset operates on a live CRM.
export class DemoStore {
  private db: Database
  // Original extractions live here (server memory) until confirmation. Nothing is persisted before Confirm.
  private drafts = new Map<string, { rep: string; original: DraftResult }>()
  constructor(path: string, now = Date.now()) {
    this.db = new Database(path, { create: true, strict: true })
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS demo_meta (revision TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS reps (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS stores (
        id TEXT PRIMARY KEY, name TEXT, area TEXT, contact TEXT, phone TEXT,
        rep TEXT REFERENCES reps(id), due INTEGER CHECK(due>=0), lat REAL, lng REAL
      );
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY, name TEXT, pack TEXT, category TEXT, price INTEGER CHECK(price>0)
      );
      CREATE TABLE IF NOT EXISTS visits (
        id TEXT PRIMARY KEY, shop TEXT REFERENCES stores(id), rep TEXT REFERENCES reps(id),
        at INTEGER, notes TEXT, next TEXT, promised INTEGER CHECK(promised>=0), deadline TEXT, alert TEXT
      );
      CREATE TABLE IF NOT EXISTS lines (
        visit TEXT REFERENCES visits(id) ON DELETE CASCADE, sku TEXT REFERENCES products(id),
        qty INTEGER CHECK(qty>0), price INTEGER CHECK(price>0), PRIMARY KEY(visit,sku)
      );
      -- Added for the review screen. Additive only: existing demo databases upgrade in place.
      -- Money in these tables is integer paise. Older tables keep whole rupees and are never rescaled.
      CREATE TABLE IF NOT EXISTS visit_extractions (
        draft_id TEXT PRIMARY KEY, visit TEXT NOT NULL UNIQUE REFERENCES visits(id) ON DELETE CASCADE,
        original TEXT NOT NULL, final TEXT NOT NULL, result TEXT NOT NULL, confirmed_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS payment_promises (
        id TEXT PRIMARY KEY, visit TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        shop TEXT NOT NULL REFERENCES stores(id), rep TEXT NOT NULL REFERENCES reps(id),
        person TEXT, action TEXT, amount_paise INTEGER NOT NULL CHECK(amount_paise>0), due_date TEXT NOT NULL,
        original_text TEXT, evidence TEXT
      );
      CREATE TABLE IF NOT EXISTS follow_ups (
        id TEXT PRIMARY KEY, visit TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        shop TEXT NOT NULL REFERENCES stores(id), rep TEXT NOT NULL REFERENCES reps(id),
        detail TEXT NOT NULL, due_date TEXT, original_text TEXT, evidence TEXT
      );
      CREATE TABLE IF NOT EXISTS manager_alerts (
        id TEXT PRIMARY KEY, visit TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        shop TEXT NOT NULL REFERENCES stores(id), rep TEXT NOT NULL REFERENCES reps(id),
        kind TEXT NOT NULL CHECK(kind IN ('competitor','stock-out')), detail TEXT NOT NULL, evidence TEXT
      );
      -- Step 04. Demo-only simulated receipts. The primary key is the idempotency key. Original promises are never edited.
      CREATE TABLE IF NOT EXISTS demo_receipts (
        id TEXT PRIMARY KEY, promise TEXT NOT NULL REFERENCES payment_promises(id) ON DELETE CASCADE,
        visit TEXT NOT NULL, shop TEXT NOT NULL, amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
        recorded_at INTEGER NOT NULL, recorded_by TEXT NOT NULL, due_after INTEGER NOT NULL, result TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS visit_locations (
        visit TEXT PRIMARY KEY REFERENCES visits(id) ON DELETE CASCADE,
        source TEXT, status TEXT NOT NULL CHECK(status IN ('near','outside','unknown')), reason TEXT NOT NULL,
        distance_m INTEGER, accuracy_m REAL, captured_at INTEGER, lat REAL, lng REAL
      );
    `)
    if (!this.db.query('SELECT 1 FROM demo_meta').get()) this.reset(now)
    this.backfill()
  }

  // Seeded and manually logged visits only carry flat columns. Mirror them into the structured tables once,
  // so promises, follow-ups and alerts are queried from one place. Idempotent and additive.
  private backfill() {
    this.db.exec(`
      INSERT INTO payment_promises (id,visit,shop,rep,person,action,amount_paise,due_date,original_text,evidence)
        SELECT v.id||':P1', v.id, v.shop, v.rep, NULL, 'Payment promise', v.promised*100, v.deadline, NULL, NULL
        FROM visits v WHERE v.promised>0 AND v.deadline<>'' AND NOT EXISTS (SELECT 1 FROM payment_promises p WHERE p.visit=v.id);
      INSERT INTO follow_ups (id,visit,shop,rep,detail,due_date,original_text,evidence)
        SELECT v.id||':F1', v.id, v.shop, v.rep, v.next, NULL, NULL, NULL
        FROM visits v WHERE v.next<>'' AND NOT EXISTS (SELECT 1 FROM follow_ups f WHERE f.visit=v.id);
      INSERT INTO manager_alerts (id,visit,shop,rep,kind,detail,evidence)
        SELECT v.id||':A1', v.id, v.shop, v.rep, CASE WHEN lower(v.alert) LIKE '%stock%' THEN 'stock-out' ELSE 'competitor' END, v.alert, NULL
        FROM visits v WHERE v.alert<>'' AND NOT EXISTS (SELECT 1 FROM manager_alerts a WHERE a.visit=v.id);
    `)
  }
  close() { this.db.close() }

  private insert(v: Visit) {
    this.db.query('INSERT INTO visits VALUES (?,?,?,?,?,?,?,?,?)')
      .run(v.id, v.shop, v.rep, v.at, v.notes, v.next, v.promised, v.deadline, v.alert)
    const add = this.db.query('INSERT INTO lines VALUES (?,?,?,?)')
    for (const line of v.lines) add.run(v.id, line.sku, line.qty, line.price)
  }

  reset(now = Date.now()) {
    this.drafts.clear()
    this.db.transaction(() => {
      // Every demo table is cleared explicitly (children first), not only through cascades. This database holds sandbox data only.
      this.db.exec(`DELETE FROM demo_receipts; DELETE FROM visit_locations; DELETE FROM visit_extractions;
        DELETE FROM payment_promises; DELETE FROM follow_ups; DELETE FROM manager_alerts;
        DELETE FROM visits; DELETE FROM stores; DELETE FROM reps; DELETE FROM products; DELETE FROM demo_meta;`)
      for (const r of reps) this.db.query('INSERT INTO reps VALUES (?,?)').run(r.id, r.name)
      for (const s of stores) this.db.query('INSERT INTO stores VALUES (?,?,?,?,?,?,?,?,?)')
        .run(s.id,s.name,s.area,s.contact,s.phone,s.rep,s.due,s.lat,s.lng)
      for (const p of products) this.db.query('INSERT INTO products VALUES (?,?,?,?,?)')
        .run(p.id,p.name,p.pack,p.category,p.price)
      for (const v of demoVisits(now)) this.insert(v)
      this.backfill()
      this.db.query('INSERT INTO demo_meta VALUES (?)').run(crypto.randomUUID())
    }).immediate()
  }

  snapshot(now = Date.now()): Snapshot {
    const visits = this.db.query('SELECT * FROM visits ORDER BY at DESC, rowid DESC').all() as Visit[]
    const lookup = new Map(visits.map(v => { v.lines = []; return [v.id,v] as const }))
    const lines = this.db.query('SELECT * FROM lines ORDER BY rowid').all() as (Visit['lines'][number] & {visit:string})[]
    for (const row of lines) {
      const {visit, ...line} = row
      lookup.get(visit)!.lines.push(line)
    }
    for (const visit of visits) visit.total = orderTotal(visit.lines)
    return {
      revision: (this.db.query('SELECT revision FROM demo_meta').get() as {revision:string}).revision,
      today: istDate(now),
      stores: this.db.query('SELECT * FROM stores ORDER BY id').all() as Store[],
      reps: this.db.query('SELECT * FROM reps ORDER BY id').all() as Rep[],
      products: this.db.query('SELECT * FROM products ORDER BY id').all() as Product[],
      visits,
      ...this.extras(istDate(now))
    }
  }

  private extras(today: string) {
    const all = <T>(sql: string) => this.db.query(sql).all() as T[]
    const receipts = all<{ id: string; promise: string; amount_paise: number; recorded_at: number; recorded_by: string }>(
      'SELECT id,promise,amount_paise,recorded_at,recorded_by FROM demo_receipts ORDER BY recorded_at, rowid')
    const promises: PromiseView[] = all<any>('SELECT * FROM payment_promises ORDER BY rowid').map(p => {
      const mine = receipts.filter(r => r.promise === p.id)
      const receivedPaise = sum(mine, r => r.amount_paise)
      const remainingPaise = p.amount_paise - receivedPaise
      return { id: p.id, visit: p.visit, shop: p.shop, rep: p.rep, person: p.person, action: p.action,
        amountPaise: p.amount_paise, receivedPaise, remainingPaise, dueDate: p.due_date,
        status: promiseStatus(remainingPaise, receivedPaise, p.due_date, today),
        receipts: mine.map(r => ({ id: r.id, amountPaise: r.amount_paise, at: r.recorded_at, by: r.recorded_by })) }
    })
    const followUps: FollowUpView[] = all<any>('SELECT id,visit,shop,rep,detail,due_date FROM follow_ups ORDER BY rowid')
      .map(f => ({ id: f.id, visit: f.visit, shop: f.shop, rep: f.rep, detail: f.detail, dueDate: f.due_date }))
    const alerts: AlertView[] = all<any>('SELECT id,visit,shop,rep,kind,detail,evidence FROM manager_alerts ORDER BY rowid')
      .map(a => ({ id: a.id, visit: a.visit, shop: a.shop, rep: a.rep, kind: a.kind, detail: a.detail, evidence: !!a.evidence }))
    const locations: LocationView[] = all<any>('SELECT visit,source,status,reason,distance_m,accuracy_m,captured_at FROM visit_locations')
      .map(l => ({ visit: l.visit, source: l.source, status: l.status, reason: l.reason, distanceM: l.distance_m, accuracyM: l.accuracy_m, capturedAt: l.captured_at }))
    const extractions = all<{ visit: string; original: string }>('SELECT visit, original FROM visit_extractions')
    const questions: Record<string, number> = {}
    for (const e of extractions) {
      try { questions[e.visit] = JSON.parse(e.original).draft.questions.length } catch { questions[e.visit] = 0 }
    }
    return { promises, followUps, alerts, locations, ai: extractions.map(e => e.visit), questions }
  }

  // Stored original extraction (server copy) plus the human-reviewed final, for the customer timeline.
  evidence(visit: string) {
    const row = this.db.query('SELECT original, final FROM visit_extractions WHERE visit=?').get(visit) as { original: string; final: string } | null
    if (!row) return { ai: false as const }
    const original = JSON.parse(row.original), final = JSON.parse(row.final)
    delete final.location
    return { ai: true as const, source: original.source as string, transcript: original.draft.transcript as string, original: original.draft, final }
  }

  // The server keeps the original extraction itself, so confirmation never trusts a client-supplied original.
  registerDraft(result: DraftResult, rep: string) {
    check(this.db.query('SELECT 1 FROM reps WHERE id=?').get(rep), 'Choose a valid field representative.')
    const id = crypto.randomUUID()
    const original = structuredClone(result)
    delete original.draftId
    this.drafts.set(id, { rep, original })
    while (this.drafts.size > 50) this.drafts.delete(this.drafts.keys().next().value as string)
    return id
  }

  // One atomic, idempotent transaction. The draft id is the visit id, so a retry can never create a second visit.
  // beforeCommit exists only so tests can prove that a late failure rolls everything back.
  confirm(input: unknown, now = Date.now(), beforeCommit?: () => void): ConfirmResult {
    const p = normalizePayload(input)
    check(/^[a-f0-9-]{36}$/i.test(p.draftId), 'Invalid draft identifier.')
    let out!: ConfirmResult
    let fresh = false
    this.db.transaction(() => {
      const done = this.db.query('SELECT result FROM visit_extractions WHERE draft_id=?').get(p.draftId) as { result: string } | null
      if (done) { out = { ...JSON.parse(done.result), replayed: true }; return }
      const state = this.snapshot(now)
      check(p.revision === state.revision, 'Demo changed. Reopen the visit.')
      const draft = this.drafts.get(p.draftId)
      check(draft, 'This draft expired. Create the draft again.')
      check(p.rep === draft.rep, 'This draft belongs to a different representative.')
      const errors = reviewErrors(p, state)
      check(!errors.length, errors[0])
      // Evidence is only accepted if it is empty (manual entry) or really occurs in the original transcript.
      const transcript = normalized(draft.original.draft.transcript)
      const grounded = (ev: string) => ev === '' || transcript.includes(normalized(ev))
      check([...p.declined, ...p.promises, ...p.followUps, ...p.alerts].every(x => grounded(x.evidence)),
        'Evidence must come from the transcript. Clear it to mark the field as manual.')
      check([...p.promises, ...p.followUps].every(x => grounded(x.dateText)), 'Date wording must come from the transcript.')

      const shop = state.stores.find(s => s.id === p.shop)!
      const lines = p.lines.map(l => ({ sku: l.sku, qty: l.qty as number, price: state.products.find(x => x.id === l.sku)!.price }))
      const orderPaise = sum(lines, l => l.qty * paise(l.price))
      const promisePaise = sum(p.promises, x => paise(x.amount as number))
      const deadline = p.promises.map(x => x.date as string).sort()[0] ?? ''
      const next = p.followUps.map(f => f.detail).join('; ').slice(0, 300)
      const alert = p.alerts.map(a => a.detail).join(' · ').slice(0, 400)
      this.db.query('INSERT INTO visits VALUES (?,?,?,?,?,?,?,?,?)')
        .run(p.draftId, shop.id, p.rep, now, p.notes, next, promisePaise / 100, deadline, alert)
      const addLine = this.db.query('INSERT INTO lines VALUES (?,?,?,?)')
      for (const l of lines) addLine.run(p.draftId, l.sku, l.qty, l.price)
      p.promises.forEach((x, i) => this.db.query(
        'INSERT INTO payment_promises (id,visit,shop,rep,person,action,amount_paise,due_date,original_text,evidence) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(p.draftId + ':P' + (i + 1), p.draftId, shop.id, p.rep, x.person, x.action, paise(x.amount as number), x.date as string, x.dateText, x.evidence))
      p.followUps.forEach((f, i) => this.db.query(
        'INSERT INTO follow_ups (id,visit,shop,rep,detail,due_date,original_text,evidence) VALUES (?,?,?,?,?,?,?,?)')
        .run(p.draftId + ':F' + (i + 1), p.draftId, shop.id, p.rep, f.detail, f.date, f.dateText, f.evidence))
      p.alerts.forEach((a, i) => this.db.query(
        'INSERT INTO manager_alerts (id,visit,shop,rep,kind,detail,evidence) VALUES (?,?,?,?,?,?,?)')
        .run(p.draftId + ':A' + (i + 1), p.draftId, shop.id, p.rep, a.kind, a.detail, a.evidence))

      // Location is classified here from the raw reading and the registered outlet. The client's opinion is never used.
      const loc = p.location
      const cls = classifyLocation(loc, shop, now)
      const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
      this.db.query('INSERT INTO visit_locations (visit,source,status,reason,distance_m,accuracy_m,captured_at,lat,lng) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(p.draftId, cls.source, cls.status, cls.reason, cls.distanceM, num(loc?.accuracy), num(loc?.capturedAt), num(loc?.lat), num(loc?.lng))

      const summary: SafeSummary = {
        store: shop.name,
        lines: lines.map(l => {
          const prod = state.products.find(x => x.id === l.sku)!
          return { name: prod.name, pack: prod.pack, qty: l.qty, unit: CARTON, amountPaise: l.qty * paise(l.price) }
        }),
        totalPaise: orderPaise,
        promises: p.promises.map(x => ({ amountPaise: paise(x.amount as number), date: x.date as string })),
        followUpDate: p.followUps.map(f => f.date).filter((d): d is string => !!d).sort()[0] ?? null
      }
      out = { visitId: p.draftId, replayed: false, shopId: shop.id, storeName: shop.name, rep: p.rep, orderPaise, promisePaise,
        outstandingRupees: shop.due, lineCount: lines.length, declinedCount: p.declined.length, whatsapp: whatsappDraft(summary),
        location: { status: cls.status, reason: cls.reason, source: cls.source } }
      const final = { ...p, lines: lines.map(l => ({ ...l, amountPaise: l.qty * paise(l.price) })), orderPaise, promisePaise }
      this.db.query('INSERT INTO visit_extractions VALUES (?,?,?,?,?,?)')
        .run(p.draftId, p.draftId, JSON.stringify(draft.original), JSON.stringify(final), JSON.stringify(out), now)
      beforeCommit?.()
      fresh = true
    }).immediate()
    if (fresh) this.drafts.delete(p.draftId)
    return out
  }

  // Demo-only, simulated receipt. Atomic and idempotent on receiptId. A promise alone never changes stores.due;
  // a recorded receipt reduces it exactly once. No bank, UPI or gateway is involved.
  recordReceipt(input: unknown, now = Date.now()): ReceiptResult {
    const data = fields(input)
    const receiptId = text(data.receiptId, 36)
    check(/^[a-f0-9-]{36}$/i.test(receiptId), 'Invalid receipt identifier.')
    check(data.confirm === 'RECORD_DEMO_RECEIPT', 'Confirm the simulated receipt before recording it.')
    const promiseId = text(data.promise, 80)
    let out!: ReceiptResult
    this.db.transaction(() => {
      const done = this.db.query('SELECT result FROM demo_receipts WHERE id=?').get(receiptId) as { result: string } | null
      if (done) { out = { ...JSON.parse(done.result), replayed: true }; return }
      const state = this.snapshot(now)
      check(data.revision === state.revision, 'Demo changed. Reopen the record.')
      const promise = state.promises.find(p => p.id === promiseId)
      check(promise, 'This payment promise no longer exists.')
      const amount = data.amount
      check(typeof amount === 'number' && Number.isInteger(amount) && amount > 0, 'Enter a whole-rupee amount of ₹1 or more.')
      const amountPaise = paise(amount)
      check(amountPaise <= promise.remainingPaise, 'Receipt exceeds the remaining promise of ' + inrPaise(promise.remainingPaise) + '.')
      const shop = state.stores.find(s => s.id === promise.shop)!
      check(amount <= shop.due, 'Receipt exceeds the outstanding balance of ' + inr(shop.due) + '.')
      const dueAfter = shop.due - amount
      const receivedPaise = promise.receivedPaise + amountPaise
      const remainingPaise = promise.remainingPaise - amountPaise
      out = { receiptId, replayed: false, promiseId, shopId: shop.id, storeName: shop.name, amountPaise, receivedPaise, remainingPaise,
        status: promiseStatus(remainingPaise, receivedPaise, promise.dueDate, state.today), outstandingRupees: dueAfter, demo: true }
      this.db.query('INSERT INTO demo_receipts (id,promise,visit,shop,amount_paise,recorded_at,recorded_by,due_after,result) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(receiptId, promise.id, promise.visit, shop.id, amountPaise, now, 'Demo finance user (simulated)', dueAfter, JSON.stringify(out))
      this.db.query('UPDATE stores SET due=? WHERE id=?').run(dueAfter, shop.id)
    }).immediate()
    return out
  }

  record(input: unknown, now = Date.now()) {
    const data = fields(input)
    this.db.transaction(() => {
      const state = this.snapshot(now)
      check(data.revision === state.revision, 'Demo changed. Reopen the visit.')
      const id = text(data.id, 36)
      check(/^[a-f0-9-]{36}$/i.test(id), 'Invalid visit identifier.')
      if (state.visits.some(v => v.id === id)) return
      const shop = state.stores.find(s => s.id === data.shop && s.rep === data.rep)
      check(shop, 'Select a store assigned to this rep.')
      check(Array.isArray(data.lines) && data.lines.length <= state.products.length, 'Check order items.')
      const used = new Set<string>()
      const lines = data.lines.map(raw => {
        const {sku,qty} = fields(raw)
        const product = state.products.find(p => p.id === sku)
        check(product && !used.has(product.id), 'Choose a different product for each line.')
        check(typeof qty === 'number' && Number.isInteger(qty) && qty > 0 && qty <= 999, 'Enter 1 to 999 whole cartons.')
        used.add(product.id)
        return {sku:product.id, qty, price:product.price}
      })
      const promised = data.promised
      const already = committedRupees(state, shop.id)
      check(typeof promised === 'number' && Number.isInteger(promised) && promised>=0 && promised<=shop.due-already,
        'Promise exceeds the uncommitted balance.')
      const deadline = promised ? text(data.deadline,10) : ''
      if (promised) check(/^\d{4}-\d{2}-\d{2}$/.test(deadline) && deadline>=state.today &&
        Number.isFinite(dayStart(deadline)) && istDate(dayStart(deadline)) === deadline, 'Choose a valid date today or later.')
      const notes = text(data.notes,500)
      check(notes || lines.length || promised, 'Enter a note, order or payment promise.')
      this.insert({id,shop:shop.id,rep:shop.rep,at:now,lines,total:orderTotal(lines),notes,
        promised,deadline,next:text(data.next,200),alert:text(data.alert,160)})
      this.backfill()
    }).immediate()
  }
}
