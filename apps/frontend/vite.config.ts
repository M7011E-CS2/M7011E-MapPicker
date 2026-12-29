import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const USER_SERVICE_URL = process.env.USER_SERVICE_URL ?? 'http://localhost:3000'

/** Paths that get the caller's Steam64 ID: same list as `identity.enrich` in the GitOps repo. */
const ENRICHED = ['/api/demos']

/**
 * Dev only: does what Traefik does in the cluster, because there is no Traefik locally.
 * 1. strip-identity: delete any X-Steam64-Id sent by the browser, so it can't be faked.
 * 2. identity: for ENRICHED paths, ask user-service who the token belongs to and set the header.
 *    A non-2xx answer goes back to the browser and the request stops, like Traefik.
 *
 * configureServer adds the middleware before Vite's own, so it runs before the proxy below.
 * It only exists in the dev server, never in the production build.
 */
function devGateway(): Plugin {
  return {
    name: 'mappick-dev-gateway',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '').split('?')[0]
        if (!path.startsWith('/api/')) return next()

        delete req.headers['x-steam64-id']
        if (!ENRICHED.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return next()

        try {
          const { authorization } = req.headers
          const answer = await fetch(`${USER_SERVICE_URL}/internal/identity`, {
            headers: authorization ? { authorization } : {},
          })
          if (!answer.ok) {
            res.statusCode = answer.status
            res.setHeader('Content-Type', answer.headers.get('content-type') ?? 'text/plain')
            res.end(await answer.text())
            return
          }
          const steam64Id = answer.headers.get('x-steam64-id')
          if (steam64Id) req.headers['x-steam64-id'] = steam64Id
        } catch {
          // user-service is not running: continue without the header (demo routes answer 409).
          server.config.logger.warn('dev gateway: user-service not reachable, no Steam64 ID added')
        }
        next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), devGateway()],
  server: {
    // Dev only: mimic the production ingress, which routes /api/users/* to the
    // user-service and strips the prefix (/api/users/health -> /health).
    proxy: {
      '/api/users': {
        target: USER_SERVICE_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/users/, '') || '/',
      },
      // /api/stats/me/maps -> stats-service /me/maps
      '/api/stats': {
        target: process.env.STATS_SERVICE_URL ?? 'http://localhost:3003',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stats/, '') || '/',
      },
      // /api/demos/<id>/complete -> demo-service /<id>/complete
      '/api/demos': {
        target: process.env.DEMO_SERVICE_URL ?? 'http://localhost:3004',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/demos/, '') || '/',
      },
      // TODO(demo): demo-only route for the Leetify lookup, remove when the import flow is redone.
      // /api/leetify/players/<id>/profile -> leetify-service /players/<id>/profile
      '/api/leetify': {
        target: process.env.LEETIFY_SERVICE_URL ?? 'http://localhost:3002',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/leetify/, '') || '/',
      },
    },
  },
})
