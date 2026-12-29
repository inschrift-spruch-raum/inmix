import { fileURLToPath } from 'node:url'

const headers = {
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Opener-Policy': 'same-origin',
}

export default {
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: '../shared',
  build: { target: 'esnext' },
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, headers },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, headers },
}
