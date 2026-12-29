// 重建测试库，再起一个只给端到端测试用的后端
import { spawn } from 'node:child_process'
import { ADMIN, sql } from './db.mjs'

sql('DROP DATABASE IF EXISTS park_e2e WITH (FORCE)', 'postgres')
sql('CREATE DATABASE park_e2e', 'postgres')

const windows = process.platform === 'win32'
const child = spawn(windows ? 'mvnw.cmd' : './mvnw', ['-q', 'spring-boot:run'], {
  cwd: 'server',
  stdio: 'inherit',
  shell: windows,
  detached: !windows,
  env: {
    ...process.env,
    SERVER_PORT: '8081',
    SPRING_DATASOURCE_URL: 'jdbc:postgresql://127.0.0.1:5432/park_e2e',
    SPRING_DATA_REDIS_URL: 'redis://127.0.0.1:6379/1',
    PARK_ADMIN_PASSWORD: ADMIN.first,
    PARK_MQTT_PREFIX: 'park-e2e', // 不和开发环境的模拟器混在一起
  },
})
const stop = () => {
  try {
    process.kill(windows ? child.pid : -child.pid, 'SIGTERM')
  } catch {
    // 已经停了
  }
  process.exit(0)
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
child.on('exit', (code) => process.exit(code ?? 1))
