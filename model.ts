export interface Rep { id: string; name: string }
export interface Store {
  id: string; name: string; area: string; contact: string; phone: string
  rep: string; due: number; lat: number; lng: number
}
export interface Product { id: string; name: string; pack: string; category: string; price: number }
export interface OrderLine { sku: string; qty: number; price: number }
export interface Visit {
  id: string; shop: string; rep: string; at: number
  notes: string; next: string; promised: number; deadline: string
  alert: string; lines: OrderLine[]; total: number
}
export interface Snapshot {
  today: string; revision: string; reps: Rep[]; stores: Store[]; products: Product[]; visits: Visit[]
}

// Calendar boundaries are always India Standard Time, independent of the laptop's zone.
export const DAY = 86400000
export const istDate = (ms: number) => new Date(ms + 19800000).toISOString().slice(0, 10)
export const dayStart = (day: string) => Date.parse(day + 'T00:00:00+05:30')
export const orderTotal = (lines: OrderLine[]) => lines.reduce((s, l) => s + l.qty * l.price, 0)
export const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((s, row) => s + value(row), 0)
