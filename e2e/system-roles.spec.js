// P16 角色权限
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

const RESET = `DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'VIEWER') AND permission_code <> 'home:view'`
test.afterEach(() => sql(RESET))

async function open(page) {
  await page.goto('/#/system/roles')
  await login(page, ADMIN.username, ADMIN.password)
  await page.getByRole('button', { name: /只读用户/ }).click()
}

test('勾权限、撤销、保存，刷新还在，那个人马上能用', async ({ page, browser }) => {
  const errors = watch(page)
  await open(page)
  const box = page.getByRole('checkbox', { name: '系统管理' })
  const save = page.getByRole('button', { name: '保存', exact: true })
  await expect(save).toBeDisabled()
  await box.check()
  await page.getByRole('button', { name: '撤销修改' }).click()
  await expect(box).not.toBeChecked()

  const other = await (await browser.newContext()).newPage()
  await other.goto('/#/system/roles')
  await login(other, 'viewer', DEV_PASSWORD)
  await expect(other.getByText('没有权限看这一页')).toBeVisible()

  await box.check()
  await page.getByRole('button', { name: /园区领导/ }).click() // 没保存不让切走
  await expect(page.getByText('先保存或撤销修改，再看别的角色')).toBeVisible()
  await save.click()
  await expect(page.getByText('已保存')).toBeVisible()
  await checkPage(page)
  await page.reload()
  await page.getByRole('button', { name: /只读用户/ }).click()
  await expect(box).toBeChecked()

  await other.reload()
  await expect(other.getByRole('button', { name: /只读用户/ })).toBeVisible()
  await other.context().close()
  expect(errors).toEqual([])
})

test('超级管理员的权限改不了', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: /超级管理员/ }).click()
  await expect(page.getByText('固定有全部权限')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '供配电' })).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: '事件调度' })).toBeChecked()
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0)
})

test('别人刚改过要先刷新；接口断开能重试', async ({ page }) => {
  const errors = watch(page, [api(409), /ERR_FAILED/])
  await open(page)
  await page.getByRole('checkbox', { name: '数据导出' }).check()
  sql(`INSERT INTO role_permissions (role_id, permission_code) SELECT id, 'twin:view' FROM roles WHERE code = 'VIEWER'`)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('别人刚改过，请刷新')).toBeVisible()
  await page.getByRole('button', { name: '刷新' }).click()
  await expect(page.getByRole('checkbox', { name: '数字孪生' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: '数据导出' })).not.toBeChecked()

  await page.route('**/api/v1/roles', (r) => r.abort())
  await page.reload()
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/roles')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('button', { name: /只读用户/ })).toBeVisible()
  expect(errors).toEqual([])
})
