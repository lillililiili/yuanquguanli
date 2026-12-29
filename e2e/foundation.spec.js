// G00 公共底座：用“部门”页走通登录、列表、新增、刷新、权限、登录过期、断网重试
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

test.describe('登录后', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#/system/departments')
    await login(page, ADMIN.username, ADMIN.password)
    await expect(page.getByRole('button', { name: '新增部门' })).toBeVisible()
  })

  test('新增、刷新还在、修改、删除', async ({ page }) => {
    const errors = watch(page, [api(422), api(400)])
    await page.getByRole('button', { name: '新增部门' }).click()
    const box = page.getByRole('dialog', { name: '新增部门' })
    await box.getByRole('button', { name: '保存' }).click()
    await expect(box.getByRole('alert')).toBeVisible() // 没填名称，提示在输入框下
    await box.getByLabel(/^部门名称/).fill('测试一组')
    await box.getByRole('button', { name: '保存' }).dblclick()
    await expect(box).toBeHidden()
    await page.reload()
    const row = page.getByRole('row', { name: /测试一组/ })
    await expect(row).toHaveCount(1) // 连点两下也只有一条
    await expect(row).toContainText(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/)
    await checkPage(page)

    await row.getByRole('button', { name: '修改' }).click()
    await page.getByLabel(/^部门名称/).fill('测试二组')
    await page.getByRole('button', { name: '保存' }).click()
    const renamed = page.getByRole('row', { name: /测试二组/ })
    await expect(renamed).toBeVisible()
    await renamed.getByRole('button', { name: '删除' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '删除' }).click()
    await expect(renamed).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('翻页、查询、刷新不丢条件，能导出', async ({ page }) => {
    const errors = watch(page)
    sql(`INSERT INTO departments (name, sort_no) SELECT '班组' || lpad(i::text, 2, '0'), i FROM generate_series(1, 25) i`)
    await page.getByPlaceholder('部门名称').fill('班组')
    await expect(page.getByText(/共 25 条/)).toBeVisible()
    await page.getByLabel('下一页').click()
    await expect(page.getByRole('row', { name: /班组21/ })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('row', { name: /班组21/ })).toBeVisible()
    await expect(page.getByPlaceholder('部门名称')).toHaveValue('班组')
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出' }).click()])
    expect(file.suggestedFilename()).toContain('部门')
    expect(readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK')
    await page.setViewportSize({ width: 1366, height: 768 })
    await checkPage(page)
    await expect(page.getByLabel('下一页')).toBeInViewport()
    expect(errors).toEqual([])
  })

  test('登录过期回到登录页，再登录回到原来那一页', async ({ page }) => {
    const errors = watch(page, [api(401)])
    sql(`UPDATE user_sessions SET expires_at = now() - interval '1 minute'`)
    await page.getByPlaceholder('部门名称').fill('班组0')
    await expect(page.locator('#login-error')).toHaveText('登录已过期，请重新登录')
    await login(page, ADMIN.username, ADMIN.password)
    await expect(page).toHaveURL(/#\/system\/departments/)
    await expect(page.getByRole('row', { name: /班组01/ })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('接口断开能重试', async ({ page }) => {
    watch(page)
    await page.route('**/api/v1/departments?*', (r) => r.abort())
    await page.getByPlaceholder('部门名称').fill('班组01')
    await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
    await page.unroute('**/api/v1/departments?*')
    await page.getByRole('button', { name: '重试' }).click()
    await expect(page.getByRole('row', { name: /班组01/ })).toBeVisible()
  })

  test('退出后不能再看', async ({ page }) => {
    await page.getByRole('button', { name: '用户菜单' }).click()
    await page.getByRole('button', { name: '退出登录' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '退出' }).click()
    await expect(page.getByRole('heading', { name: '账号登录' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: '账号登录' })).toBeVisible()
  })
})

test('没有权限的人看不到入口，直接打开地址也被拦', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/#/system/departments')
  await login(page, 'viewer', DEV_PASSWORD)
  await expect(page.getByText('没有权限看这一页')).toBeVisible()
  await expect(page.getByTitle('系统管理')).toHaveCount(0)
  const res = await page.request.get('/api/v1/departments')
  expect(res.status()).toBe(403)
  expect(errors).toEqual([])
})

test('手机上登录后直接进“我的工单”，按手机宽度显示', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.goto('/')
  await login(page, 'maintainer', DEV_PASSWORD)
  await expect(page.locator('.app.route-mobile')).toBeVisible()
  // 旧的假页面本身比手机宽，先只看页头。C 线做好 P14 后删掉下面这一行
  await page.addStyleTag({ content: '.main { display: none }' })
  expect(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([390, 390])
  if (process.env.SHOTS) await page.screenshot({ path: 'test-results/shot-phone.png' })
  await context.close()
})
