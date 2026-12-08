import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync, existsSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

const GITHUB_PAGES_BASE = '/keirin-datalavo/'

// Exclude retired web analysis assets from delivery, not from the source archive.
const RETIRED_WEB_ASSETS = [
  'data/monthly-review/',
  'data/analytics/kurari-ex-result-trend-lab-history/',
  'data/analytics/kurari-ex/history/',
  'data/analytics/kurari-ex/analysis/',
  'data/analytics/kurari-ex/race-risk/',
  'data/analytics/kurari-ex/race-risk-history/',
  'data/analytics/kurari-ex/prediction-performance/',
  'data/analytics/kurari-ex/prediction-failure/',
  'data/analytics/kurari-ex/prediction-failure-guidance/',
]

export const isRetiredWebAsset = (path: string) => {
  const normalized = path.replaceAll('\\', '/').replace(/^\/+/, '')
  return RETIRED_WEB_ASSETS.some(prefix => normalized === prefix.slice(0, -1) || normalized.startsWith(prefix))
}

const retainedPublicAssets = (): Plugin => {
  let config: ResolvedConfig
  return {
    name: 'retained-public-assets',
    configResolved(value) { config = value },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        let pathname: string
        try {
          pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
        } catch {
          res.statusCode = 400
          res.end('Invalid URL')
          return
        }
        const path = pathname.startsWith(config.base) ? pathname.slice(config.base.length) : pathname
        if (isRetiredWebAsset(path)) {
          res.statusCode = 404
          res.end('Retired analysis page asset')
          return
        }
        next()
      })
    },
    closeBundle() {
      if (config.command !== 'build' || !existsSync(config.publicDir)) return
      cpSync(config.publicDir, resolve(config.root, config.build.outDir), {
        recursive: true,
        filter: source => !isRetiredWebAsset(relative(config.publicDir, source)),
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), retainedPublicAssets()],
  build: { copyPublicDir: false },
  base: mode === 'github' ? GITHUB_PAGES_BASE : '/',
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api/races-page-weather': {
        target: 'https://api.open-meteo.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/races-page-weather/, '/v1/forecast'),
      },
    },
  },
}))
