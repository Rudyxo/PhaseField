export interface Rep { id: string; name: string }
export interface Store {
  id: string; name: string; area: string; contact: string; phone: string
  rep: string; due: number; lat: number; lng: number
  city?: string; address?: string; category?: string; verification?: 'pending' | 'verified'
  firstVisit?: string; balanceNote?: string; balanceEvidence?: string
}
export interface Product { id: string; name: string; pack: string; category: string; price: number; pricePaise?: number; brand?: string; unit?: 'carton' }
export interface OrderLine { sku: string; qty: number; price: number; pricePaise?: number }
export interface ProductRequest {
  id: string; visit: string; shop: string; rep: string; at: number
  originalName: string; name: string; qty: number | null; unit: string; brand: string; notes: string; evidence: string
  status: 'pending' | 'mapped' | 'added' | 'rejected' | 'competitor'; sku: string | null
}
export interface Visit {
  id: string; shop: string; rep: string; at: number
  notes: string; next: string; promised: number; deadline: string
  alert: string; lines: OrderLine[]; total: number
}

export type PromiseStatus = 'pending' | 'partially fulfilled' | 'fulfilled' | 'overdue'
// Money in these views is integer paise. stores.due stays in whole rupees.
export interface PromiseView {
  id: string; visit: string; shop: string; rep: string; person: string | null; action: string | null
  amountPaise: number; receivedPaise: number; remainingPaise: number; dueDate: string; status: PromiseStatus
  receipts: { id: string; amountPaise: number; at: number; by: string }[]
}
export interface FollowUpView { id: string; visit: string; shop: string; rep: string; detail: string; dueDate: string | null }
export interface AlertView {
  id: string; visit: string; shop: string; rep: string; kind: 'competitor' | 'stock-out'; detail: string; evidence: boolean
}
export type LocationStatus = 'near' | 'outside' | 'unknown'
// Raw coordinates are never part of the snapshot. Only the server-computed classification is.
export interface LocationView {
  visit: string; source: 'device' | 'sample' | null; status: LocationStatus; reason: string
  distanceM: number | null; accuracyM: number | null; capturedAt: number | null
}
export interface Snapshot {
  requests: ProductRequest[]
  today: string; revision: string; reps: Rep[]; stores: Store[]; products: Product[]; visits: Visit[]
  promises: PromiseView[]; followUps: FollowUpView[]; alerts: AlertView[]; locations: LocationView[]
  // Visit ids that have a stored AI extraction, and how many questions each draft left open.
  ai: string[]; questions: Record<string, number>
}

// Calendar boundaries are always India Standard Time, independent of the laptop's zone.
export const DAY = 86400000
export const istDate = (ms: number) => new Date(ms + 19800000).toISOString().slice(0, 10)
export const dayStart = (day: string) => Date.parse(day + 'T00:00:00+05:30')
export const unitPaise = (p: Pick<Product, 'price' | 'pricePaise'>) => p.pricePaise ?? p.price * 100
export const orderTotal = (lines: OrderLine[]) => lines.reduce((s, l) => s + l.qty * unitPaise(l), 0) / 100
export const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((s, row) => s + value(row), 0)

export const promiseStatus = (remainingPaise: number, receivedPaise: number, dueDate: string, today: string): PromiseStatus =>
  remainingPaise <= 0 ? 'fulfilled' : dueDate < today ? 'overdue' : receivedPaise > 0 ? 'partially fulfilled' : 'pending'

// Whole rupees of the outstanding balance that are already covered by an unpaid promise.
export const committedRupees = (db: Pick<Snapshot, 'promises'>, shop: string) =>
  Math.ceil(sum(db.promises.filter(p => p.shop === shop), p => p.remainingPaise) / 100)
