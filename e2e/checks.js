import { expect } from '@playwright/test'

// 每个页面用例都要过的检查，取自实战包的 check_ui_smoke.mjs
const BANNED = ['纳入', '依据', '分母为', '综上所述', '口径', '旨在', '赋能', '抓手', '围绕', '予以', '闭环']

/** 故意造成的接口失败，传给 watch 的 allow。例 api(422) */
export const api = (code) => new RegExp(`status of ${code}`)

/** 在登录页登录。开发账号见 server/src/main/resources/db/devdata/R__m01_users.sql，密码是 DEV_PASSWORD */
export async function login(page, username, password) {
  await page.getByLabel('账号', { exact: true }).fill(username)
  await page.locator('input[name=password]').fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

/** 开始记录报错。allow 是这个用例故意造成的失败，写正则 */
export function watch(page, allow = []) {
  const errors = []
  const add = (t) => allow.some((r) => r.test(t)) || errors.push(t)
  page.on('console', (m) => m.type() === 'error' && add(m.text() + ' ' + m.location().url))
  page.on('pageerror', (e) => add('页面脚本出错：' + e.message))
  return errors
}

/** 不横向撑破、不露异常值、没有裂图、没有套话、同页不重复 */
export async function checkPage(page) {
  if (process.env.SHOTS) await page.screenshot({ path: `test-results/shot-${Date.now()}.png` })
  const found = await page.evaluate((banned) => {
    const text = document.body.innerText
    const out = []
    const over = document.documentElement.scrollWidth - innerWidth
    if (over > 4) out.push(`横向超出 ${over}px`)
    for (const w of ['undefined', 'NaN', '[object Object]', 'null', 'false', ...banned]) if (text.includes(w)) out.push('出现 ' + w)
    if (/\d{4}-\d\d-\d\dT\d\d:/.test(text)) out.push('出现没转换的时间')
    for (const img of document.images) if (img.complete && !img.naturalWidth) out.push('裂图 ' + img.src)
    const seen = new Set()
    for (const el of document.querySelectorAll('h1,h2,h3,h4,p,.sub,[role=alert]')) {
      const t = el.innerText.trim()
      if (!el.offsetParent || (t.match(/[\u4e00-\u9fff]/g) || []).length < 8) continue
      if (seen.has(t)) out.push('重复出现：' + t)
      seen.add(t)
    }
    return out
  }, BANNED)
  expect(found).toEqual([])
}
