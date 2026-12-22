// Server statico minimale (zero dipendenze) per la cartella dist/.
// Pensato per stare dietro un reverse proxy: di default ascolta su 0.0.0.0.
import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(process.env.WWW_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'))
const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? '0.0.0.0'

if (!existsSync(path.join(root, 'index.html'))) {
  console.error(`index.html non trovato in ${root}: esegui prima la build.`)
  process.exit(1)
}

// La CSP è definita una sola volta (vite.config.ts → meta tag): la riusiamo anche come header HTTP.
const indexHtml = readFileSync(path.join(root, 'index.html'), 'utf8')
const rawCsp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(indexHtml)?.[1]
// Il valore nel meta tag è escapato per HTML: lo decodifichiamo per usarlo come header.
const csp = rawCsp?.replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
if (!csp) {
  console.error('CSP non trovata in index.html: la build è stata fatta con `npm run build`?')
  process.exit(1)
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
}

const baseHeaders = {
  'Content-Security-Policy': csp,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
}

const server = http.createServer(async (req, res) => {
  const send = (code, body, headers = {}) => {
    res.writeHead(code, { ...baseHeaders, ...headers })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method Not Allowed', { Allow: 'GET, HEAD' })
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (pathname === '/healthz') return send(200, 'ok', { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })

    let rel = decodeURIComponent(pathname)
    if (rel.includes('\0')) return send(400, 'Bad Request')
    if (rel.endsWith('/')) rel += 'index.html'
    const file = path.join(root, path.normalize(rel))
    if (file !== root && !file.startsWith(root + path.sep)) return send(403, 'Forbidden')

    let target = file
    let st = await stat(target).catch(() => null)
    if (!st || !st.isFile()) {
      target = path.join(root, 'index.html') // fallback SPA
      st = await stat(target)
    }
    const ext = path.extname(target).toLowerCase()
    const isAsset = target.includes(`${path.sep}assets${path.sep}`)
    const body = await readFile(target)
    send(200, body, {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
  } catch (e) {
    console.error(e)
    if (!res.headersSent) send(500, 'Internal Server Error')
  }
})

server.listen(port, host, () => console.log(`md-to-docx in ascolto su http://${host}:${port} (root: ${root})`))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)))
