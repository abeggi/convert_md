import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// CSP restrittiva, iniettata solo nella build di produzione
// (il dev server di Vite usa script inline per l'HMR).
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
].join('; ')

function cspPlugin(): Plugin {
  return {
    name: 'inject-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend',
        },
        {
          tag: 'meta',
          attrs: { name: 'referrer', content: 'no-referrer' },
          injectTo: 'head-prepend',
        },
      ]
    },
  }
}

export default defineConfig({
  plugins: [react(), cspPlugin()],
  build: {
    assetsInlineLimit: 0, // niente data: URI nei CSS/JS → CSP senza eccezioni
    modulePreload: { polyfill: false }, // il polyfill sarebbe uno script inline
    target: 'es2022',
  },
})
