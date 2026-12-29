// 提交前自检：npm run check
// 查四样：规矩文件大小、旧迁移脚本和密钥；迁移脚本编号；正式页面和文档的文案；假数据有没有进正式页面
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const python = ['python3', 'python', 'py'].find((c) => spawnSync(c, ['--version']).status === 0)
if (!python) {
  console.error('没有找到 Python 3.9 以上版本，先安装再跑')
  process.exit(2)
}
let failed = false
function run(script, ...args) {
  const r = spawnSync(python, ['-X', 'utf8', join('tools/checks', script), ...args], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  if (r.status === 0) return
  failed = true
  console.error(r.stdout + r.stderr)
}

const base = spawnSync('git', ['rev-parse', '--verify', '-q', 'origin/main']).status === 0 ? 'origin/main' : 'HEAD'
run('check_repo_guard.py', '--repo', '.', '--base', base)

// 从 App.jsx 开始顺着 import 找出正式页面用到的文件。假页面在 fakePages.jsx 里，不查
const used = new Set()
function follow(file) {
  if (used.has(file) || !/\.jsx?$/.test(file)) return
  used.add(file)
  for (const [, , path] of readFileSync(file, 'utf8').matchAll(/(from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
    const at = join(file, '..', path)
    const hit = [at, at + '.js', at + '.jsx'].find((p) => existsSync(p) && statSync(p).isFile())
    if (hit && !hit.endsWith('fakePages.jsx')) follow(hit)
  }
}
follow(join('src', 'App.jsx'))
for (const dir of readdirSync(join('src', 'pages'), { withFileTypes: true }).filter((d) => d.isDirectory())) {
  for (const f of readdirSync(join('src', 'pages', dir.name))) {
    if (/\.(tab|header)\.jsx$/.test(f)) follow(join('src', 'pages', dir.name, f))
  }
}
for (const file of used) {
  run('check_copy_style.py', file)
  const p = file.replaceAll('\\', '/')
  if (p === 'src/store.js' || p.startsWith('src/data/')) {
    failed = true
    console.error(`${p}：正式页面用到了假数据`)
  }
}
// “闭环”在 docs/02 里是引用要删的界面原词
for (const doc of ['AGENTS.md', 'CONTEXT.md', 'README.md', ...readdirSync('docs', { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => 'docs/' + f)]) {
  run('check_copy_style.py', doc, '--allow-word', '闭环')
}
// 几条线同时加迁移脚本，编号重了后端启动不了
const versions = {}
for (const f of readdirSync('server/src/main/resources/db/migration')) {
  const v = f.split('__')[0]
  if (versions[v]) {
    failed = true
    console.error(`迁移脚本编号重了：${versions[v]} 和 ${f}`)
  }
  versions[v] = f
}
console.log(failed ? '\n没通过，按上面列的改' : `通过：查了 ${used.size} 个正式前端文件和全部文档`)
process.exit(failed ? 1 : 0)
