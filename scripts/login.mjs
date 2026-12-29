import { randomBytes, pbkdf2Sync, createCipheriv } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'

// 单独保管构建密钥。发布物只含带随机盐的挑战和加密后的工作区，源码分发后首次启动生成独立凭据。
const keyFile = resolve('.park-key')
const accountFile = resolve('本机登录信息.txt')
export function provision() {
  if (!existsSync(keyFile)) {
    const salt = randomBytes(16).toString('base64')
    const password = randomBytes(12).toString('base64url')
    const key = pbkdf2Sync('admin\n'+password, salt, 600000, 32, 'sha256').toString('base64')
    writeFileSync(accountFile, '数智园区管控平台\r\n账号    admin\r\n密码    '+password+'\r\n请单独保管，勿将本文件放入网站或源码包。\r\n', { mode: 0o600, flag:'wx' })
    writeFileSync(keyFile, JSON.stringify({salt,key}), {mode:0o600, flag:'wx'})
    console.log('已为本机生成账号和密码，请查看项目根目录的 本机登录信息.txt')
  }
  const { salt, key } = JSON.parse(readFileSync(keyFile, 'utf8'))
  const lock = source => {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm',Buffer.from(key, 'base64'),iv)
    return Buffer.concat([iv,cipher.update(source),cipher.final(),cipher.getAuthTag()]).toString('base64')
  }
  return {salt, lock}
}
export function loginPlugin() {
  const { salt, lock } = provision()
  const gate = () => readFileSync('scripts/gate.js','utf8')
    .replace('__PARK_SALT__',salt).replace('__PARK_TEST__',lock('park'))
  const inject = (html, encrypted='') => html.replace('</body>', () =>
    '<script type="application/octet-stream" id="sealed">'+encrypted+'</script><script type="module">'+gate()+'</script></body>')
  return {
    name:'park-protected-entry', enforce:'post',
    transformIndexHtml: {
      order:'post',
      handler(html, ctx) {
        if (!ctx.server) return html
        return inject(html.replace(/<script type="module" src="\/src\/main.jsx(?:\?[^"]*)?"><\/script>/,''))
      },
    },
    writeBundle: {
      order:'post', sequential:true,
      handler({ dir }) {
        const index=resolve(dir,'index.html')
        const html=readFileSync(index,'utf8')
        const entry=html.match(/<script type="module" crossorigin(?: src="\.\/(assets\/index-[\w-]+\.js)")?>([\s\S]*?)<\/script>/)
        if (!entry) throw Error('未找到应用脚本，停止生成发布包')
        const js=entry[1] ? readFileSync(resolve(dir,entry[1]),'utf8').replaceAll('import.meta.url','new URL("./assets/", document.baseURI).href') : entry[2]
        if (!js.includes('root')) throw Error('应用脚本不完整')
        const code=lock(gzipSync(js))
        writeFileSync(index,inject(html.replace(entry[0],''),code))
        if (entry[1]) unlinkSync(resolve(dir,entry[1]))
      },
    },
  }
}
