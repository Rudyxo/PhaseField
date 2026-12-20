import { Database } from 'bun:sqlite'
import { demoVisits, products, reps, stores } from './seed'
import { dayStart, istDate, orderTotal, sum, type Product, type Rep, type Snapshot, type Store, type Visit } from './model'

export class InputError extends Error {}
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
    `)
    if (!this.db.query('SELECT 1 FROM demo_meta').get()) this.reset(now)
  }
  close() { this.db.close() }

  private insert(v: Visit) {
    this.db.query('INSERT INTO visits VALUES (?,?,?,?,?,?,?,?,?)')
      .run(v.id, v.shop, v.rep, v.at, v.notes, v.next, v.promised, v.deadline, v.alert)
    const add = this.db.query('INSERT INTO lines VALUES (?,?,?,?)')
    for (const line of v.lines) add.run(v.id, line.sku, line.qty, line.price)
  }

  reset(now = Date.now()) {
    this.db.transaction(() => {
      this.db.exec('DELETE FROM visits; DELETE FROM stores; DELETE FROM reps; DELETE FROM products; DELETE FROM demo_meta;')
      for (const r of reps) this.db.query('INSERT INTO reps VALUES (?,?)').run(r.id, r.name)
      for (const s of stores) this.db.query('INSERT INTO stores VALUES (?,?,?,?,?,?,?,?,?)')
        .run(s.id,s.name,s.area,s.contact,s.phone,s.rep,s.due,s.lat,s.lng)
      for (const p of products) this.db.query('INSERT INTO products VALUES (?,?,?,?,?)')
        .run(p.id,p.name,p.pack,p.category,p.price)
      for (const v of demoVisits(now)) this.insert(v)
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
      visits
    }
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
      const already = sum(state.visits.filter(v => v.shop === shop.id), v => v.promised)
      check(typeof promised === 'number' && Number.isInteger(promised) && promised>=0 && promised<=shop.due-already,
        'Promise exceeds the uncommitted balance.')
      const deadline = promised ? text(data.deadline,10) : ''
      if (promised) check(/^\d{4}-\d{2}-\d{2}$/.test(deadline) && deadline>=state.today &&
        Number.isFinite(dayStart(deadline)) && istDate(dayStart(deadline)) === deadline, 'Choose a valid date today or later.')
      const notes = text(data.notes,500)
      check(notes || lines.length || promised, 'Enter a note, order or payment promise.')
      this.insert({id,shop:shop.id,rep:shop.rep,at:now,lines,total:orderTotal(lines),notes,
        promised,deadline,next:text(data.next,200),alert:text(data.alert,160)})
    }).immediate()
  }
}
