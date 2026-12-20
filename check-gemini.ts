import { DemoStore } from './database'
import { config, extract, DraftError } from './extraction'

const db = new DemoStore(':memory:')
const provider=config()
const started=Date.now()
try {
  if(!provider.key) throw new DraftError(503,'missing_key','Set GEMINI_API_KEY in .env.')
  if(!/^gemini-[a-z0-9.-]+$/.test(provider.model))throw new DraftError(400,'model','Check GEMINI_MODEL.')
  const headers={'x-goog-api-key':provider.key}
  console.log('Checking the Gemini model catalog for',provider.model)
  const models=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    {headers,signal:AbortSignal.timeout(12000),redirect:'error'})
  if(!models.ok) {
    throw new DraftError(models.status,'catalog','Model lookup failed. Check access, quota and API restrictions.')
  }
  const names:string[]=(await models.json()).models.map((m:{name:string})=>m.name.replace(/^models\//,''))
  if(!names.includes(provider.model)){
    console.log('Available Flash names:',names.filter(n=>/^gemini-[0-9.]+-flash(-lite)?$/.test(n)).join(', ')||'none listed')
    throw new DraftError(404,'model','This model was not listed for your key. Check GEMINI_MODEL in .env before retrying.')
  }
  console.log('Model listed. Catalog lookup:',Date.now()-started,'ms')
  const extractionStarted=Date.now()
  const send=(async (url:RequestInfo|URL,init?:RequestInit)=>{
    const response=await fetch(url,init)
    console.log('Extraction HTTP',response.status)
    return response
  }) as typeof fetch
  const res = await extract({
    text: 'Vaishali Nagar wale Gupta General Store. Parle-G das rupaye wale das carton, nahi, aath carton final. Monaco das wala nahi chahiye.'
  },db.snapshot(),'REP_01',{...provider,send})
  const {customer,orders,declined}=res.draft
  console.log('Live response from',res.model,'in',Date.now()-extractionStarted,'ms')
  const ok=customer?.outletId==='SHOP_03' && orders.length===1 && orders[0].skuId==='SKU_01'
    && orders[0].quantity===8 && declined.some(item=>item.skuId==='SKU_02')
  console.log(ok?'PASS — Gupta, 8 Parle-G cartons, Monaco declined.':'Review needed — the extracted draft did not match the expected correction or refusal.')
  if(!ok)process.exitCode=1
} catch(e) {
  const code=(e as {code?:string})?.code
  console.error(e instanceof DraftError ? [e.status,e.code,e.message].join(' ') :
    'Model lookup failed. '+(code && ['ENOTFOUND','EAI_AGAIN','ECONNRESET','ETIMEDOUT','ECONNREFUSED'].includes(code)?code:
      e instanceof Error && e.name==='TimeoutError'?'Timeout':'Network or invalid catalog response.'))
  process.exitCode=1
} finally { db.close(); console.log('Elapsed time', Date.now()-started, 'ms') }
