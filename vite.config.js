import { defineConfig } from 'vite'
import { loginPlugin } from './scripts/login.mjs'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ mode }) => {
  const single = mode === 'single' || process.env.SINGLE === '1'
  return {
    base: './',
    plugins: [react(), ...(single ? [viteSingleFile()] : []), loginPlugin()],
    build: { outDir: single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 4000 },
    server: { host: '127.0.0.1', port: 4173, fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.park-key', '**/本机登录信息.txt'],
    } },
    preview: { host: true, port: 4173 },
  }
})
