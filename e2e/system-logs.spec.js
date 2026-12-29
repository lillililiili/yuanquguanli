// P17 操作日志
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

const KEYWORD = '用户 / 操作 / 对象'

test('登录和操作都有记录，能按条件查、翻页、导出，刷新不丢条件', async ({ page }) => {
  const errors = watch(page, [api(401)])
  sql(`INSERT INTO operation_logs (username_snapshot, real_name_snapshot, module, action, target_type, target_no, detail, client_ip, succeeded, created_at)
    SELECT 'crew', '巡检员', 'M04', '归档事件', '事件', 'EV-20260301-' || lpad(i::text, 3, '0'), NULL, '10.0.0.8', i % 5 <> 0,
    '2026-03-01T23:30:00+08:00'::timestamptz + i * interval '1 minute' FROM generate_series(1, 60) i`)
  await page.goto('/#/system/logs')
  await login(page, ADMIN.username, 'wrong-password')
  await expect(page.locator('#login-error')).toContainText('账号或密码不对')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.getByRole('row', { name: /系统管理员 admin.*登录.*成功/ }).first()).toBeVisible()
  await expect(page.getByRole('row', { name: /admin.*登录.*失败/ }).first()).toBeVisible()
  await checkPage(page)

  await page.getByLabel('开始日期').fill('2026-03-01')
  await page.getByLabel('结束日期').fill('2026-03-01')
  await expect(page.getByText(/共 29 条/)).toBeVisible() // 过了北京时间零点的不算
  await page.getByLabel('结束日期').fill('2026-03-02')
  await page.getByLabel('模块').selectOption({ label: '事件中心' })
  await page.getByLabel('结果').selectOption({ label: '成功' })
  await page.getByPlaceholder(KEYWORD).fill('ev-20260301')
  await expect(page.getByText(/共 48 条/)).toBeVisible()
  await page.getByLabel('下一页').click()
  await expect(page.getByRole('row', { name: /EV-20260301-011/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('row', { name: /EV-20260301-011/ })).toBeVisible()
  await expect(page.getByLabel('模块')).toHaveValue('M04')
  await expect(page.getByLabel('开始日期')).toHaveValue('2026-03-01')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出' }).click()])
  expect(file.suggestedFilename()).toBe('操作日志.xlsx')
  expect(readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK')
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)
  expect(errors).toEqual([])
})

test('没权限的打不开；接口断开能重试', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage()
  await other.goto('/#/system/logs')
  await login(other, 'leader', DEV_PASSWORD)
  await expect(other.getByText('没有权限看这一页')).toBeVisible()
  expect((await other.request.get('/api/v1/operation-logs')).status()).toBe(403)
  await other.context().close()

  await page.goto('/#/system/logs')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.getByRole('row', { name: /登录/ }).first()).toBeVisible()
  await page.route('**/api/v1/operation-logs?*', (r) => r.abort())
  await page.getByPlaceholder(KEYWORD).fill('leader')
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/operation-logs?*')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('row', { name: /孟刚 leader/ }).first()).toBeVisible()
})
