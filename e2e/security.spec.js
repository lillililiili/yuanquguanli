// P10 智慧安防：摄像机、识别记录复核和导出、算法设置、周界、权限、接口失败
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

const open = async (page, user, path = '', password = DEV_PASSWORD) => {
  await page.goto('/#/security' + path)
  await login(page, user, password)
}
const dialog = (page, name) => page.getByRole('dialog', { name })
const card = (page, name) => page.locator('.sec-kpi', { hasText: name })

test.beforeEach(() => {
  sql('DELETE FROM recognition_records')
  sql(`UPDATE ai_algorithms SET enabled = true, threshold = 0.85`)
  sql(`INSERT INTO recognition_records (source_record_no, camera_id, algorithm_id, camera_name_snapshot, location_snapshot, result_code, confidence,
      captured_at, received_at)
    SELECT 'E2E-' || i, c.id, a.id, '储能站摄像机', '储能站 1F', CASE WHEN i = 1 THEN 'CLIMBING' ELSE 'PERSON' END, 0.9 + i * 0.001,
      now() - i * interval '1 second', now()
    FROM generate_series(1, 25) i, cameras c, ai_algorithms a WHERE c.channel_no = 'E1-CAM' AND a.code = 'PERIMETER'`)
})

test('看摄像机，查记录、复核、导出，刷新还在', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'dispatcher')
  await expect(card(page, '今日识别记录')).toContainText('25')
  await expect(page.getByText('视频未接入')).toHaveCount(9) // 没有视频服务，不放假画面
  await checkPage(page)

  await page.getByLabel('楼栋').selectOption({ label: sql(`SELECT building_name FROM v_device_state WHERE point_code = 'E1-CAM'`) })
  await page.getByRole('button', { name: '查看 储能站摄像机' }).click()
  const camera = dialog(page, '储能站摄像机')
  await expect(camera.getByRole('button', { name: '抓拍' })).toBeDisabled()
  await camera.getByRole('button', { name: '识别记录' }).click()

  const list = dialog(page, '识别记录')
  await expect(list.getByText('共 25 条')).toBeVisible()
  await list.getByLabel('识别结果').selectOption({ label: '攀爬翻越' })
  await expect(list.getByText('共 1 条')).toBeVisible()
  await checkPage(page)
  const [file] = await Promise.all([page.waitForEvent('download'), list.getByRole('button', { name: '导出' }).click()])
  expect(file.suggestedFilename()).toBe('识别记录.xlsx')
  await page.reload()
  await expect(list.getByText('共 1 条')).toBeVisible()

  await list.getByRole('cell', { name: '攀爬翻越' }).click()
  await page.getByRole('button', { name: '识别正确' }).click()
  await expect(page.getByRole('button', { name: '识别正确' })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(list.getByRole('cell', { name: '识别正确' })).toBeVisible()
  await list.getByRole('button', { name: '关闭' }).click()
  await expect(page.locator('.sec-algo', { hasText: '周界入侵' })).toContainText('复核 1 条，太少先不算')
  expect(errors).toEqual([])
})

test('管理员改算法，填错有提示，保存后刷新还在', async ({ page }) => {
  const errors = watch(page, [api(400)])
  await open(page, ADMIN.username, '', ADMIN.password)
  const row = page.locator('.sec-algo', { hasText: '电动车进电梯' })
  await row.getByRole('button', { name: '设置' }).click()
  const box = dialog(page, '电动车进电梯')
  await box.getByLabel(/^报警阈值/).fill('0')
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByRole('alert')).toHaveText('填 1 到 100')
  await box.getByLabel(/^报警阈值/).fill('92.5')
  await box.getByPlaceholder('名称、位置、编号').fill('储能站')
  await box.getByLabel('全选搜到的').check()
  await checkPage(page)
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box).toBeHidden()
  await expect(row).toContainText('1 台摄像机')
  await row.getByRole('switch').click()
  await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
  await expect(card(page, '启用的识别算法')).toContainText('7')
  expect(sql(`SELECT threshold FROM ai_algorithms WHERE code = 'EBIKE'`)).toBe('0.9250')
  expect(errors).toEqual([])
})

test('安保人员能看周界、不能改算法和导出；接口失败能重试', async ({ page }) => {
  const errors = watch(page, [api(500), /Failed to load/])
  await open(page, 'guard')
  await expect(page.locator('.sec-algo')).toHaveCount(8)
  await expect(page.getByRole('switch')).toHaveCount(0)
  await card(page, '周界防区').click()
  const zones = dialog(page, '周界巡查')
  await expect(zones.getByRole('row')).toHaveCount(25)
  await expect(zones.getByText('未接入')).toHaveCount(24)
  await checkPage(page)
  await zones.getByRole('button', { name: '关闭', exact: true }).last().click()

  await page.route('**/api/v1/recognitions*', (r) => r.fulfill({ status: 500, json: { code: 50001, message: '系统出错，请重试' } }))
  await card(page, '今日识别记录').click()
  const list = dialog(page, '识别记录')
  await expect(list.getByText('系统出错，请重试')).toBeVisible()
  await expect(list.getByRole('button', { name: '导出' })).toHaveCount(0)
  await page.unroute('**/api/v1/recognitions*')
  await list.getByRole('button', { name: '重试' }).click()
  await expect(list.getByText('共 25 条')).toBeVisible()
  expect(errors).toEqual([])
})

test('运维人员打不开智慧安防', async ({ page }) => {
  await open(page, 'maintainer')
  await expect(page.locator('.sec-page')).toHaveCount(0)
})
