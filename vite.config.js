import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const backend = process.env.PARK_BACKEND || 'http://127.0.0.1:8080'
const proxy = {
  '/api': { target: backend },
  '/ws': { target: backend, ws: true },
}

// 打包时把假页面换成空文件，假数据、演示视频都不进正式包
const dropFakePages = {
  name: 'drop-fake-pages',
  apply: 'build',
  enforce: 'pre',
  load: (id) => (id.endsWith('/src/fakePages.jsx') ? 'export default null' : null),
}

export default defineConfig({
  base: './',
  plugins: [react(), dropFakePages],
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
