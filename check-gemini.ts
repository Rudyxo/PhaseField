import { DemoStore } from './database'
import { config, DraftError, extract } from './extraction'
import { normUnit, normalized } from './review'

// One live request, fictional data, no confirmations or writes to the demo.
const db = new DemoStore(':memory:')
const start = Date.now()
try {
  const text = 'Visited Amber Lane Foods in Sindhi Camp, Jaipur. The retailer ordered 8 cartons of Parle-G ₹10 pack and requested supply of 5 cartons of Nova Pear 250 ml. Both are final.'
  const {draft,model} = await extract({text},db.snapshot(),'REP_01',config())
  const outlet = draft.customer?.outletId === null && normalized(draft.customer.name).includes('amber lane foods')
  const known = draft.orders.some(o=>o.skuId==='SKU_01' && o.quantity===8 && normUnit(o.unit)==='carton')
  const unmapped = draft.orders.some(o=>o.skuId===null && normalized(o.name).includes('nova pear') && o.quantity===5 && normUnit(o.unit)==='carton')
  const ok = outlet && known && unmapped && draft.orders.length===2 && draft.balanceEvidence===null
  console.log(ok?'PASS':'REVIEW',model,{outlet,known,unmapped,orderCount:draft.orders.length,noBalance:draft.balanceEvidence===null})
  if(!ok) process.exitCode=1
} catch(e) {
  console.error(e instanceof DraftError ? [e.status,e.code,e.message].join(' ') : 'The live check could not complete.')
  process.exitCode=1
} finally {
  db.close()
  console.log('Elapsed ms',Date.now()-start)
}
