// P19 系统设置
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

test.afterEach(() => sql('DELETE FROM system_settings'))

test('改名称、登录时间、通知对象，刷新还在', async ({ page }) => {
  const errors = watch(page, [api(400)])
  await page.goto('/#/system/settings')
  await login(page, ADMIN.username, ADMIN.password)
  const name = page.getByLabel(/^园区名称/)
  await expect(name).toHaveValue('恒源园区')
  await expect(page.getByRole('button', { name: '保存' })).toBeDisabled()
  await name.fill('')
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('请输入园区名称')).toBeVisible()

  await name.fill('恒源示范园区')
  await page.getByLabel(/^登录后几小时/).fill('4')
  const urgent = page.getByRole('group', { name: '紧急事件通知' })
  await urgent.getByRole('combobox').selectOption({ label: '赵敏 · 物业服务中心' })
  await urgent.getByRole('combobox').selectOption({ label: '孟刚 · 综合办公室' })
  await urgent.getByRole('button', { name: '去掉孟刚' }).click()
  await page.getByRole('button', { name: '保存' }).click()
  await expect(page.getByText('已保存')).toBeVisible()
  await page.reload()
  await expect(name).toHaveValue('恒源示范园区')
  await expect(page.getByLabel(/^登录后几小时/)).toHaveValue('4')
  await expect(urgent.locator('.tag')).toHaveText(/赵敏/)
  await checkPage(page)
  expect(errors).toEqual([])
})

test('没权限的打不开；接口断开能重试', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage()
  await other.goto('/#/system/settings')
  await login(other, 'dispatcher', DEV_PASSWORD)
  await expect(other.getByText('没有权限看这一页')).toBeVisible()
  expect((await other.request.get('/api/v1/settings')).status()).toBe(403)
  await other.context().close()

  await page.route('**/api/v1/settings', (r) => r.abort())
  await page.goto('/#/system/settings')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/settings')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByLabel(/^园区名称/)).toBeVisible()
})
