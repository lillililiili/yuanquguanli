import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const backend = process.env.PARK_BACKEND || 'http://127.0.0.1:8080'
const proxy = {
  '/api': { target: backend },
  '/ws': { target: backend, ws: true },
}

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 4000 },
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    proxy,
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.park-key', '**/本机登录信息.txt', '**/local-admin-password.txt'],
    },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  test: { include: ['src/**/*.test.{js,jsx}'], environment: 'jsdom' },
})
