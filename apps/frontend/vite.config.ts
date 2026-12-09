import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Dev only: mimic the production ingress, which routes /api/users/* to the
    // user-service and strips the prefix (/api/users/health -> /health).
    proxy: {
      '/api/users': {
        target: process.env.USER_SERVICE_URL ?? 'http://localhost:3000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/users/, '') || '/',
      },
      // /api/stats/me/maps -> stats-service /me/maps
      '/api/stats': {
        target: process.env.STATS_SERVICE_URL ?? 'http://localhost:3003',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/stats/, '') || '/',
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
