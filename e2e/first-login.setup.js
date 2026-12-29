// 最先跑：把 admin 的初始密码改掉，后面的用例才能登录
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN } from './db.mjs'

test('初始密码登录后必须先改密码', async ({ page }) => {
  const errors = watch(page, [api(401), api(422), api(400)])
  await page.goto('/')
  await login(page, ADMIN.username, 'wrong-password')
  await expect(page.locator('#login-error')).toContainText('账号或密码')
  await checkPage(page)
  await login(page, ADMIN.username, ADMIN.first)
  const box = page.getByRole('dialog', { name: '请先修改初始密码' })
  await box.getByLabel('原密码').fill(ADMIN.first)
  await box.getByLabel(/^新密码/).fill(ADMIN.password)
  await box.getByLabel('再输一次新密码').fill('not-the-same-1')
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('两次输入的不一样')).toBeVisible()
  await box.getByLabel('再输一次新密码').fill(ADMIN.password)
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box).toBeHidden()
  expect(errors).toEqual([])
})
