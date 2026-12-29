// 系统管理的“基础资料”：下载、检查、导入
import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'
import { excel } from './excel.mjs'

const count = (page, name) => page.locator('.bd-tile').filter({ has: page.getByText(name, { exact: true }) }).locator('b')
const HEAD = ['车位号', '区', '有充电桩', '用途', '停用']

test('下载的能原样传回去；改一行、加一行，导入后刷新还在', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/#/system/base-data')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(count(page, '车位')).toHaveText(sql('SELECT count(*) FROM parking_spaces WHERE deleted_at IS NULL'))
  await expect(count(page, '测点')).toHaveText(Number(sql('SELECT count(*) FROM device_points WHERE deleted_at IS NULL')).toLocaleString('en-US'))
  const before = +(await count(page, '车位').innerText())
  await checkPage(page)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '下载 Excel' }).click()])
  expect(file.suggestedFilename()).toBe('基础资料.xlsx')
  expect(execFileSync('unzip', ['-p', await file.path(), 'xl/workbook.xml'], { encoding: 'utf8' }).match(/<sheet /g)).toHaveLength(16)

  await page.getByRole('button', { name: '上传', exact: true }).click()
  const box = page.getByRole('dialog', { name: '上传基础资料' })
  await box.getByLabel('文件').setInputFiles(await file.path())
  await box.getByRole('button', { name: '检查' }).click()
  await expect(box.getByText('和现有的一样，不用导入')).toBeVisible({ timeout: 20_000 })

  const pick = (rows) => box.getByLabel('文件').setInputFiles({ name: '车位.xlsx', mimeType: 'application/octet-stream', buffer: excel({ 车位: rows }) })
  await pick([HEAD, ['C-160', 'C', '否', '访客优先', ''], ['E2E-001', 'C', '是', '普通', '']])
  await box.getByRole('button', { name: '检查' }).click()
  await expect(box.getByRole('row', { name: /^车位/ })).toHaveText('车位1100')
  await checkPage(page)
  expect(sql(`SELECT count(*) FROM parking_spaces WHERE space_no = 'E2E-001'`)).toBe('0') // 检查不写库
  await box.getByRole('button', { name: '导入 2 条' }).click()
  await expect(box).toBeHidden()
  await page.reload()
  await expect(count(page, '车位')).toHaveText(String(before + 1))
  expect(sql(`SELECT usage_type FROM parking_spaces WHERE space_no = 'C-160'`)).toBe('VISITOR')

  // 停用掉，别的用例里车位数不变
  await page.getByRole('button', { name: '上传', exact: true }).click()
  await pick([HEAD, ['C-160', 'C', '否', '普通', ''], ['E2E-001', 'C', '是', '普通', '是']])
  await box.getByRole('button', { name: '检查' }).click()
  await box.getByRole('button', { name: '导入 2 条' }).click()
  await expect(count(page, '车位')).toHaveText(String(before))
  expect(errors).toEqual([])
})

test('写错一行，说清哪张表第几行，整批不导', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/#/system/base-data')
  await login(page, ADMIN.username, ADMIN.password)
  await page.getByRole('button', { name: '上传', exact: true }).click()
  const box = page.getByRole('dialog', { name: '上传基础资料' })
  await box.getByLabel('文件').setInputFiles({
    name: '基础资料.xlsx',
    mimeType: 'application/octet-stream',
    buffer: excel({ 车位: [HEAD, ['E2E-002', 'C', '', '普通', '']], 房间: [['楼栋', '楼层', '房间号', '名称'], ['B1', '99', 'E2E', '没有这层']] }),
  })
  await box.getByRole('button', { name: '检查' }).click()
  await expect(box.getByRole('alert')).toContainText('有 1 处错')
  await expect(box.getByRole('row', { name: /^房间 2 楼层/ })).toContainText('没有 B1 的 99 层')
  await expect(box.getByRole('button', { name: /^导入/ })).toHaveCount(0)
  await checkPage(page)
  expect(errors).toEqual([])
})

test('没有系统管理权限，看不到这一页', async ({ page }) => {
  await page.goto('/#/system/base-data')
  await login(page, 'guard', DEV_PASSWORD)
  await expect(page.getByRole('button', { name: '下载 Excel' })).toHaveCount(0)
})
