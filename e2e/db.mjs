import { execFileSync } from 'node:child_process'

export const ADMIN = { username: 'admin', first: 'E2e-first-2026', password: 'E2e-admin-2026' }

export const DEV_PASSWORD = 'Park-dev-2026'

/** 在依赖服务的 PostgreSQL 里执行 SQL，返回查到的内容 */
export function sql(text, database = 'park_e2e') {
  return execFileSync(
    'docker',
    ['compose', '-f', 'deploy/compose.yml', 'exec', '-T', 'postgres', 'psql', '-U', 'park', '-d', database, '-v', 'ON_ERROR_STOP=1', '-qtAc', text],
    { encoding: 'utf8' },
  ).trim()
}
