import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DemoStore, InputError } from './database'

const root = import.meta.dir
const assets = {
  '/style.css': 'style.css',
  '/jaipur.svg': 'jaipur.svg',
  '/mark.svg': 'mark.svg',
}
const routes = new Set(['/rep','/manager','/customers'])
const json = (value: unknown, status=200) => Response.json(value, {status,headers:{'Cache-Control':'no-store'}})

export async function launch(store: DemoStore, port = 3000) {
  const build = await Bun.build({entrypoints:[join(root,'client.ts')],target:'browser'})
  if (!build.success) throw new AggregateError(build.logs,'Browser build failed')
  const script = await build.outputs[0].text()
  return Bun.serve({
    hostname:'127.0.0.1', port, maxRequestBodySize: 32768,
    async fetch(req) {
      const url = new URL(req.url)
      const path = url.pathname
      if (!['127.0.0.1','localhost'].includes(url.hostname)) return new Response('Local access only',{status:403})
      if (req.method === 'GET') {
        if (path === '/') return Response.redirect(new URL('/rep',url),302)
        if (routes.has(path)) return new Response(Bun.file(join(root,'index.html')), {headers:{
          'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
          'Cache-Control':'no-store'
        }})
        if (path === '/client.js') return new Response(script,{headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}})
        if (Object.hasOwn(assets,path)) return new Response(Bun.file(join(root, assets[path as keyof typeof assets])))
        if (path === '/api/demo') return json(store.snapshot())
      }
      if (req.method === 'POST' && ['/api/demo/reset','/api/demo/visits'].includes(path)) {
        if (req.headers.get('origin') !== url.origin || req.headers.get('content-type') !== 'application/json')
          return json({error:'Same-origin JSON required.'},403)
        try {
          const input = await req.json()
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
