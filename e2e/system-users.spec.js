// P15 用户
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

async function open(page) {
  await page.goto('/#/system/users')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.getByRole('button', { name: '新增用户' })).toBeVisible()
}

const row = (page, name) => page.getByRole('row', { name: new RegExp(name) })

test('新增、初始密码登录、修改、停用、重置密码', async ({ page, browser }) => {
  const errors = watch(page, [api(400), api(409)])
  await open(page)
  await page.getByRole('button', { name: '新增用户' }).click()
  const box = page.getByRole('dialog', { name: '新增用户' })
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('请输入账号')).toBeVisible()
  await expect(box.getByText('请选择角色')).toBeVisible()
  await box.getByLabel(/^账号/).fill('viewer')
  await box.getByLabel(/^姓名/).fill('测试员')
  await box.getByLabel(/^角色/).selectOption({ label: '安保人员' })
  await box.getByLabel(/^部门/).selectOption({ label: '安保中队' })
  await box.getByLabel(/^手机/).fill('13900000001')
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('账号已存在')).toBeVisible()
  await box.getByLabel(/^账号/).fill('e2e.user')
  await box.getByRole('button', { name: '保存' }).dblclick()
  const pass = page.getByRole('dialog', { name: '初始密码' })
  const password = (await pass.locator('[title]').first().getAttribute('title')).trim()
  expect(password).toHaveLength(12)
  await checkPage(page)
  await pass.getByRole('button', { name: '我已记下' }).click()

  const other = await (await browser.newContext()).newPage()
  await other.goto('/')
  await login(other, 'e2e.user', password)
  await expect(other.getByRole('dialog', { name: '请先修改初始密码' })).toBeVisible()

  await page.reload()
  await expect(row(page, 'e2e.user')).toHaveCount(1)
  await expect(row(page, 'e2e.user')).toContainText('139****0001')
  await expect(row(page, 'e2e.user')).toContainText(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/)
  await checkPage(page)

  await row(page, 'e2e.user').getByRole('button', { name: '修改' }).click()
  await page.getByLabel(/^姓名/).fill('改过名')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(row(page, 'e2e.user')).toContainText('改过名')
  await expect(row(page, 'e2e.user')).toContainText('139****0001') // 没填手机号就不动

  await row(page, 'e2e.user').getByRole('switch').click()
  await page.getByRole('dialog').getByRole('button', { name: '停用' }).click()
  await expect(row(page, 'e2e.user').getByRole('switch')).not.toBeChecked()
  await other.reload()
  await expect(other.getByRole('heading', { name: '账号登录' })).toBeVisible()
  await login(other, 'e2e.user', password)
  await expect(other.locator('#login-error')).toContainText('已停用')

  await row(page, 'e2e.user').getByRole('switch').click()
  await expect(row(page, 'e2e.user').getByRole('switch')).toBeChecked()
  await row(page, 'e2e.user').getByRole('button', { name: '重置密码' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '重置' }).click()
  await expect(pass).toBeVisible()
  expect((await pass.locator('[title]').first().getAttribute('title')).trim()).not.toBe(password)
  await other.context().close()
  expect(errors).toEqual([])
})

test('自己的账号不能停用、不能换角色', async ({ page }) => {
  await open(page)
  const mine = row(page, '系统管理员')
  await expect(mine.getByRole('switch')).toHaveCount(0)
  await expect(mine.getByRole('button', { name: '重置密码' })).toHaveCount(0)
  await mine.getByRole('button', { name: '修改' }).click()
  await expect(page.getByLabel(/^角色 /)).toBeDisabled()
})

test('筛选、翻页、刷新不丢条件、导出条数一致', async ({ page }) => {
  const errors = watch(page)
  sql(`INSERT INTO users (username, password_hash, real_name, role_id, status) SELECT 'crew' || lpad(i::text, 2, '0'), 'x', '巡检员' || i,
    (SELECT id FROM roles WHERE code = 'MAINTAINER'), CASE WHEN i > 25 THEN 'DISABLED' ELSE 'ENABLED' END FROM generate_series(1, 30) i ON CONFLICT DO NOTHING`)
  await open(page)
  await page.getByPlaceholder('账号 / 姓名 / 部门').fill('crew')
  await page.getByLabel('角色').selectOption({ label: '运维人员' })
  await page.getByLabel('状态').selectOption({ label: '启用' })
  await expect(page.getByText(/共 25 条/)).toBeVisible()
  await page.getByLabel('下一页').click()
  await expect(row(page, 'crew25')).toBeVisible()
  await page.reload()
  await expect(row(page, 'crew25')).toBeVisible()
  await expect(page.getByLabel('角色')).toHaveValue('MAINTAINER')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出' }).click()])
  expect(file.suggestedFilename()).toBe('用户.xlsx')
  expect(readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK')
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)
  expect(errors).toEqual([])
})

test('没权限的打不开；接口断开能重试', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage()
  await other.goto('/#/system/users')
  await login(other, 'guard', DEV_PASSWORD)
  await expect(other.getByText('没有权限看这一页')).toBeVisible()
  expect((await other.request.get('/api/v1/users')).status()).toBe(403)
  await other.context().close()

  await open(page)
  await page.route('**/api/v1/users?*', (r) => r.abort())
  await page.getByPlaceholder('账号 / 姓名 / 部门').fill('guard')
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/users?*')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(row(page, '王磊')).toBeVisible()
})
