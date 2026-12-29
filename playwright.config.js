import { defineConfig } from '@playwright/test'

// 端到端测试自己起一套：后端 8081、前端 4174、数据库 park_e2e（每次重建），不碰开发用的数据。
// 先起依赖服务：docker compose -f deploy/compose.yml up -d --wait
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  workers: 1, // 几个用例共用一套数据，按顺序跑
  timeout: 30_000,
  use: {
    // 有的 Linux 没设中文环境，下载的中文文件名会丢
    launchOptions: { env: { ...process.env, LC_ALL: 'C.UTF-8' } },
    baseURL: 'http://127.0.0.1:4174',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    { name: '首次登录', testMatch: '*.setup.js' },
    { name: '页面', testMatch: '*.spec.js', dependencies: ['首次登录'] },
  ],
  webServer: [
    {
      command: 'node e2e/backend.mjs',
      url: 'http://127.0.0.1:8081/api/v1/health',
      timeout: 180_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: 'npx vite --port 4174',
      url: 'http://127.0.0.1:4174',
      env: { PARK_BACKEND: 'http://127.0.0.1:8081' },
    },
  ],
})
