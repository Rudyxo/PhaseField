import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DemoStore, InputError } from './database'
import {config, DraftError, extract, parseNote, replay, type GeminiConfig} from './extraction'
import { MAX_AUDIO, CLIENT_MS } from './draft-model'

const root = import.meta.dir
const assets = {
  '/style.css': 'style.css',
  '/voice.css': 'voice.css',
  '/polish.css': 'polish.css',
  '/jaipur.svg': 'jaipur.svg',
  '/mark.svg': 'mark.svg',
}
const routes = new Set(['/rep','/manager','/customers'])
const json = (value: unknown, status=200) => Response.json(value, {status,headers:{'Cache-Control':'no-store'}})

export async function launch(store: DemoStore, port = 3000, gemini: GeminiConfig = config()) {
  const build = await Bun.build({entrypoints:[join(root,'client.ts')],target:'browser'})
  if (!build.success) throw new AggregateError(build.logs,'Browser build failed')
  const script = await build.outputs[0].text()
  return Bun.serve({
    hostname:'127.0.0.1', port, maxRequestBodySize: MAX_AUDIO + 1024, idleTimeout:CLIENT_MS/1000+5,
    async fetch(req) {
      const url = new URL(req.url)
      const path = url.pathname
      if (!['127.0.0.1','localhost'].includes(url.hostname)) return new Response('Local access only',{status:403})
      if (req.method === 'GET') {
        if (path === '/') return Response.redirect(new URL('/rep',url),302)
        if (routes.has(path)) return new Response(Bun.file(join(root,'index.html')), {headers:{
          'Content-Security-Policy':"default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
          'Cache-Control':'no-store'
        }})
        if (path === '/client.js') return new Response(script,{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}})
        if (Object.hasOwn(assets,path)) return new Response(Bun.file(join(root, assets[path as keyof typeof assets])))
        if (path === '/api/demo') return json(store.snapshot())
        const evidence = path.match(/^\/api\/visits\/([A-Za-z0-9_:-]{1,40})\/evidence$/)
        if (evidence) return json(store.evidence(evidence[1]))
        if (path === '/api/drafts/sample') {
          const asked = url.searchParams.get('rep') || 'REP_01'
          const rep = store.snapshot().reps.some(r => r.id === asked) ? asked : 'REP_01'
          const result = replay(store.snapshot())
          return json({ ...result, draftId: store.registerDraft(result, rep) })
        }
      }
      if (req.method === 'POST' && path === '/api/drafts') {
        if (req.headers.get('origin') !== url.origin || req.headers.get('x-phasefield') !== 'draft')
          return json({error:'Only local draft requests are allowed.'},403)
        try {
          const note=await parseNote(req)
          const rep=url.searchParams.get('rep')||''
          const result=await extract(note,store.snapshot(),rep,gemini,req.signal)
          return json({...result,draftId:store.registerDraft(result,rep)})
        } catch (err) {
          if(err instanceof DraftError) return json({code:err.code,error:err.message},err.status)
          return json({error:'Could not process this note. Please retry.'},500)
        }
      }
      if (req.method === 'POST' && ['/api/demo/reset','/api/demo/visits','/api/visits/confirm','/api/receipts'].includes(path)) {
        if (req.headers.get('origin') !== url.origin || req.headers.get('content-type') !== 'application/json')
          return json({error:'Same-origin JSON required.'},403)
        try {
          const body = await req.text()
          if (body.length > 32768) return json({error:'Visit too large.'},413)
          const input = JSON.parse(body)
          if (path === '/api/visits/confirm') return json({ result: store.confirm(input), snapshot: store.snapshot() })
          if (path === '/api/receipts') return json({ result: store.recordReceipt(input), snapshot: store.snapshot() })
          if (path.endsWith('/reset')) {
            if (input?.confirm !== 'RESET_DEMO' || input.revision !== store.snapshot().revision)
              throw new InputError('Confirm the demo reset again.')
            store.reset()
          } else store.record(input)
          return json(store.snapshot())
        } catch (err) {
          if (err instanceof InputError || err instanceof SyntaxError) return json({error:err.message},400)
          console.error(err)
          return json({error:'Unable to write to the local demo.'},500)
        }
      }
      return new Response('Not found',{status:404})
    }
  })
}

if (import.meta.main) {
  const dir = join(root, 'data')
  mkdirSync(dir,{recursive:true})
  const store = new DemoStore(join(dir,'demo.sqlite'))
  const server = await launch(store, Number(process.env.PORT || 3000)).catch(err => {
    if (process.env.PORT || err.code !== 'EADDRINUSE') throw err
    console.warn('Port 3000 is already occupied. Trying 3001.')
    return launch(store, 3001)
  })
  console.log('PhaseField · local demo')
  for (const path of [...routes, '/api/demo']) {
    const url = new URL(path,server.url)
    const response = await fetch(url)
    if (!response.ok) throw new Error('Startup check failed for ' + path)
    if (path === '/api/demo') {
      const data = await response.json()
      console.log(data.stores.length,'stores,',data.products.length,'SKUs,',data.reps.length,'reps,',data.visits.length,'visits')
    } else {
      await response.text()
      console.log(response.status, url.href)
    }
  }
}
