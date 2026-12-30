// P08 能源管理和“能源参数”。用电量直接写进 M06 自己的表，收读数的过程由后端 EnergyTest 测
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const TODAY = `(now() AT TIME ZONE 'Asia/Shanghai')::date`
const START = `(${TODAY}::timestamp AT TIME ZONE 'Asia/Shanghai')`
const month = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7)

const clean = () => sql(`DELETE FROM energy_hourly; DELETE FROM energy_daily; DELETE FROM load_forecasts; DELETE FROM peak_strategies;
  DELETE FROM carbon_targets; DELETE FROM load_limits WHERE valid_from > '2020-02-01'; DELETE FROM carbon_factors WHERE valid_from > '2020-02-01'`)

/** 近 7 天的日用电、今天逐时用电、一批预测和一个待采纳的方案 */
function feed() {
  clean()
  sql(`INSERT INTO energy_daily (meter_id, stat_date, energy_kwh, quality, category_snapshot, building_id_snapshot, building_name_snapshot,
      carbon_factor_snapshot, carbon_kg)
    SELECT m.id, ${TODAY} - d, x.kwh, 'GOOD', m.category, m.building_id, b.name, 0.5, x.kwh * 0.5
    FROM energy_meters m LEFT JOIN buildings b ON b.id = m.building_id CROSS JOIN generate_series(0, 6) d
      CROSS JOIN LATERAL (SELECT CASE m.scope WHEN 'PARK' THEN 8000 WHEN 'FLOOR' THEN 250 ELSE
        CASE m.category WHEN 'HVAC' THEN 105 WHEN 'LIGHTING' THEN 57.5 WHEN 'POWER' THEN 52.5 ELSE 35 END END AS kwh) x;
    INSERT INTO energy_hourly (meter_id, hour_start, energy_kwh, quality, category_snapshot, building_id_snapshot, end_at)
    SELECT m.id, ${START} + h * interval '1 hour', CASE WHEN m.scope = 'PARK' THEN 330 ELSE 3 END, 'GOOD', m.category, m.building_id,
      LEAST(now(), ${START} + (h + 1) * interval '1 hour')
    FROM energy_meters m, generate_series(-24, extract(hour FROM now() AT TIME ZONE 'Asia/Shanghai')::int) h WHERE m.scope <> 'FLOOR';
    INSERT INTO load_forecasts (batch_no, target_time, forecast_kw, model_name_snapshot, generated_at)
    SELECT 'E2E', now() + i * interval '1 second', CASE i WHEN 40 THEN 938.6 ELSE 890 END, '负荷预测', now() FROM generate_series(20, 60, 10) i;
    INSERT INTO power_minutely (minute_at, load_kw, grid_kw, quality)
    SELECT m, 780, 700, 'GOOD' FROM generate_series(date_trunc('minute', now() - interval '3 hours'), now(), interval '1 minute') m ON CONFLICT DO NOTHING;
    INSERT INTO peak_strategies (title, actions, start_at, end_at, forecast_peak_kw_snapshot, limit_kw_snapshot, expected_cut_kw, status)
    SELECT '冷机错峰', jsonb_build_array(jsonb_build_object('deviceId', id, 'deviceName', name, 'action', '负荷降到 70%', 'command', 'SET_LOAD',
      'params', '{"pct":70}'::jsonb, 'cutKw', 45.5)), now(), now() + interval '1 minute', 938.6, 900, 45.5, 'SUGGESTED' FROM devices ORDER BY id LIMIT 1`)
}

async function open(page, username = 'dispatcher') {
  await page.goto('/#/energy')
  await login(page, username, DEV_PASSWORD)
  await expect(page.locator('.en-page')).toBeVisible()
}

test.beforeAll(() => {
  // 单独挂一个测点，登记电表时选它
  sql(`INSERT INTO device_points (device_id, code, name, unit) SELECT id, 'e2e_kwh', '测试累计电量', 'kWh' FROM devices ORDER BY id LIMIT 1 ON CONFLICT DO NOTHING`)
})
test.afterAll(() => {
  clean()
  sql(`DELETE FROM energy_meters WHERE meter_no LIKE 'E2E%'; DELETE FROM device_points WHERE code = 'e2e_kwh'`)
})

test('没有数据时显示横线和暂无，不编数字', async ({ page }) => {
  const errors = watch(page)
  clean()
  await open(page)
  const kpi = page.locator('.kpi', { hasText: '今日用电量' })
  await expect(kpi).toContainText('—')
  await expect(page.getByText('暂无预测')).toBeVisible()
  await expect(page.getByText('暂无方案')).toBeVisible()
  await expect(page.getByText('本月目标 —')).toBeVisible()
  await checkPage(page)
  expect(errors).toEqual([])
})

test('看用电、预测超限、核对和碳排放', async ({ page }) => {
  const errors = watch(page)
  feed()
  sql(`INSERT INTO carbon_targets (period, target_t) VALUES ('${month()}', 200)`)
  await open(page)
  await expect(page.locator('.kpi', { hasText: '今日用电量' })).toContainText('8,000.0kWh')
  await expect(page.locator('.kpi', { hasText: '今日碳排放' })).toContainText('4.00t')
  await expect(page.locator('.en-peak')).toContainText('预计超上限 38.6 kW')
  const balance = page.locator('.card', { hasText: '总表和分项核对' })
  await expect(balance).toContainText('42.0%')
  await expect(balance).toContainText('差额')
  await expect(page.getByText(/本月已用 .* t，目标 200.0 t/)).toBeVisible()
  await expect(page.locator('.en-page canvas')).toHaveCount(4)
  await checkPage(page)
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)
  expect(errors).toEqual([])
})

test('去处理打开采纳，设备没响应时说清楚，方案还能再采纳', async ({ page }) => {
  const errors = watch(page, [api(503)])
  feed()
  await page.route('**/adopt', (r) => r.fulfill({ status: 503, json: { code: 50301, message: '设备没有响应', data: null, traceId: 'abc' } }))
  await open(page)
  await page.getByRole('button', { name: '去处理' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('负荷降到 70%')
  await box.getByRole('button', { name: '采纳并下发' }).click()
  await expect(box.getByRole('alert')).toHaveText('设备没有响应')
  await box.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('button', { name: '采纳方案' })).toBeEnabled()
  expect(errors).toEqual([])
})

test('接口断开能重试；领导只能看，安保看不到', async ({ page }) => {
  const errors = watch(page, [/ERR_FAILED/, api(401)]) // 清掉登录状态后会有一次 401
  feed()
  await page.route('**/energy/load-curve*', (r) => r.abort())
  await open(page, 'leader')
  await expect(page.getByRole('alert')).toContainText('连不上服务器')
  await page.unroute('**/energy/load-curve*')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.locator('.en-peak')).toBeVisible()
  await expect(page.getByRole('button', { name: '采纳方案' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '去处理' })).toHaveCount(0)
  await page.context().clearCookies()
  await page.reload()
  await login(page, 'guard', DEV_PASSWORD)
  await expect(page.getByRole('button', { name: '通行管理' }).or(page.getByRole('link', { name: '通行管理' }))).toBeVisible()
  await expect(page.locator('.en-page')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('能源参数：改上限、因子、目标，登记和删除电表，刷新还在', async ({ page }) => {
  const errors = watch(page, [api(400), api(409)])
  clean()
  sql(`UPDATE users SET must_change_password = false WHERE username = 'admin';
    INSERT INTO users (username, password_hash, real_name, role_id, must_change_password)
    SELECT 'e2e-energy', (SELECT password_hash FROM users WHERE username = 'dispatcher'), '能源管理员', id, false FROM roles WHERE code = 'SUPER_ADMIN'
    ON CONFLICT DO NOTHING`)
  await page.goto('/#/system?tab=energy')
  await login(page, 'e2e-energy', DEV_PASSWORD)
  await page.getByText('能源参数', { exact: true }).first().click()
  const box = page.getByRole('dialog')
  const save = () => box.getByRole('button', { name: '保存' }).click()

  await page.getByRole('button', { name: '改上限' }).click()
  await save()
  await expect(box.getByText('请填负荷上限')).toBeVisible()
  await box.getByLabel(/^上限/).fill('950')
  await save()
  await expect(box).toBeHidden()

  // 填错的能作废，确认后标出来，不再给按钮
  await page.getByRole('button', { name: '作废', exact: true }).first().click()
  await expect(box).toContainText('作废负荷上限 950 kW')
  await box.getByRole('button', { name: '作废', exact: true }).click()
  await expect(box).toBeHidden()
  await expect(page.getByText(/\d\d-\d\d \d\d:\d\d 作废/)).toHaveCount(1)
  await page.getByRole('button', { name: '改上限' }).click()
  await box.getByLabel(/^上限/).fill('950')
  await save()
  await expect(box).toBeHidden()

  await page.getByRole('button', { name: '设目标' }).click()
  await box.getByLabel(/^月份/).fill(month())
  await box.getByLabel(/^目标/).fill('120.5')
  await save()
  await expect(box).toBeHidden()

  await page.getByRole('button', { name: '改因子' }).click()
  await box.getByLabel(/^因子/).fill('0.58')
  await box.getByLabel(/^生效日期/).fill('2020-05-01')
  await box.getByLabel(/^来源/).fill('测试')
  await save()
  await expect(box.getByText('不能早于今天')).toBeVisible()
  await box.getByRole('button', { name: '取消' }).click()

  await page.getByRole('button', { name: '新增电表' }).click()
  await box.getByLabel(/^电表编号/).fill('E2E-1')
  await box.getByLabel(/^名称/).fill('测试空调表')
  await box.getByLabel(/^范围/).selectOption('CATEGORY')
  await save()
  await expect(box.getByText('请选测点')).toBeVisible()
  await box.getByLabel(/^找测点/).fill('测试累计')
  await expect(box.getByLabel(/^累计电量测点/).locator('option')).toHaveCount(2)
  await box.getByLabel(/^累计电量测点/).selectOption({ index: 1 })
  await save()
  await expect(box.getByText('分项电表要选分项')).toBeVisible()
  await box.getByLabel(/^分项/).selectOption('HVAC')
  await box.getByLabel(/^上级电表/).selectOption({ label: '园区总表' })
  await checkPage(page)
  await box.getByRole('button', { name: '保存' }).dblclick()
  await expect(box).toBeHidden()

  await page.reload()
  await expect(page.locator('.ep-top')).toContainText('950 kW')
  await expect(page.locator('.ep-top')).toContainText('120.5 t')
  await page.getByPlaceholder('编号、名称').fill('E2E')
  const row = page.locator('tbody tr')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('空调')
  await expect(row).toContainText('园区总表')
  await checkPage(page)
  await row.getByRole('button', { name: '修改' }).click()
  await box.getByLabel(/^名称/).fill('改过的表')
  await save()
  await expect(row).toContainText('改过的表')
  await row.getByRole('button', { name: '删除' }).click()
  await box.getByRole('button', { name: '删除' }).click()
  await expect(page.getByText('没有找到')).toBeVisible()
  expect(errors).toEqual([])
})
