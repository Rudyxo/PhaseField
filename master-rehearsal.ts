// Optional manual QA server. Each representative has one labelled sample.
// No Gemini connection, disk database, API key, or changes to the regular demo.
import { DemoStore } from './database'
import { validateDraft, replay } from './extraction'
import { launch } from './server'
import type { Snapshot } from './model'
import type { DraftResult, VisitDraft } from './draft-model'

export function rehearsal(db:Snapshot, rep:string):DraftResult {
  if (!['REP_01','REP_02','REP_03'].includes(rep)) return replay(db)
  const fresh=rep==='REP_01', mixed=rep==='REP_02'
  const name=fresh?'Amber Lane Foods':mixed?'Mehta Kirana':'Gupta General Store'
  const balanceEvidence=fresh?'Reported old balance ₹3,200':null
  const orders:VisitDraft['orders']=[]
  if (fresh || mixed) orders.push({name:'Parle-G ₹10',skuId:'SKU_01',quantity:8,unit:'carton',
    previousQuantity:null,previousEvidence:null,evidence:'8 cartons Parle-G ₹10'})
  if (mixed) orders.push({name:'Nova Pear 250 ml',skuId:null,quantity:5,unit:'cartons',
    previousQuantity:null,previousEvidence:null,evidence:'5 cartons Nova Pear 250 ml'})
  const transcript=[name,...orders.map(o=>o.evidence),balanceEvidence].filter(Boolean).join('. ')+'.'
  const original={transcript,discussion:'Fictional visit to '+name,balanceEvidence,
    customer:{name,outletId:mixed?'SHOP_09':fresh?null:'SHOP_03',evidence:name},orders,
    declined:[],commitments:[],nextActions:[],competitorSignals:[],stockOuts:[],questions:[]}
  return {source:'sample',model:null,asOf:new Date().toISOString(),draft:validateDraft(original,db,rep)}
}
if(import.meta.main){
  const server=await launch(new DemoStore(':memory:'),3128,{key:'',model:''},rehearsal)
  console.log('Isolated QA · '+server.url.href+'rep · Replay sample with Aarav (new outlet), Diya (mixed order), Kabir (ambiguous Gupta).')
  console.log('Ctrl+C closes this temporary demo. All changes disappear on exit.')
}
