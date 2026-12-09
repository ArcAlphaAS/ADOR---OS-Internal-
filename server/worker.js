// ADOR OS on Cloudflare Workers (static assets + a small API).
// Requests to /api/* run the shared handlers in ./handlers.js; everything
// else is the built app in dist/ (served by Cloudflare's asset layer, with
// index.html as the fallback for the single-page app — see wrangler.jsonc).
import { cloudflare } from './cloudflare.js'
import { googleExchange, googleRefresh, meetSpace, adorIA } from './handlers.js'
import { pushConfig, pushSend } from './push.js'
import { deadlinesRun } from './deadlines.js'
import { runJobs, jobsRun } from './jobs.js'
import { linkPreview } from './linkPreview.js'

const ROUTES = {
  '/api/google-calendar/exchange': cloudflare(googleExchange),
  '/api/google-calendar/refresh': cloudflare(googleRefresh),
  '/api/google-meet/space': cloudflare(meetSpace),
  '/api/ador-ia': cloudflare(adorIA),
  '/api/push/config': cloudflare(pushConfig),
  '/api/push/send': cloudflare(pushSend),
  '/api/link-preview': cloudflare(linkPreview),
  '/api/deadlines/run': cloudflare(deadlinesRun),
  '/api/jobs/run': cloudflare(jobsRun),
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    const route = ROUTES[pathname]
    if (route) return route({ request, env })
    if (pathname.startsWith('/api/')) return new Response(JSON.stringify({ error: 'No encontrado' }), { status: 404, headers: { 'Content-Type': 'application/json' } })
    return env.ASSETS.fetch(request)
  },
  // Cron (cada 30 min, wrangler.jsonc): trabajos en segundo plano con la app cerrada (server/jobs.js).
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runJobs(env).catch((e) => console.error('jobs', e.message)))
  },
}
