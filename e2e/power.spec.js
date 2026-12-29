// P09 供配电。实时值和曲线直接写进 M07 自己的表，收读数的过程由后端 PowerTest 测
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const day = (offset) => new Date(Date.now() + 8 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10)

/** 给每个元件一个刚收到的读数 */
function feed(ago = '0 minutes') {
  sql(`INSERT INTO power_point_maps (node_id, metric, point_id, last_value, last_quality, last_collected_at)
    SELECT n.id, m.metric, 800000 + n.id * 20 + m.i, m.v, 'GOOD', now() - interval '${ago}' FROM power_nodes n JOIN (VALUES
      (1,'BREAKER','SWITCH',1),(2,'LINE','VOLTAGE_KV',10.31),(3,'LINE','CURRENT_A',14.7),(4,'METER','POWER_KW',382.1),
      (5,'METER','POWER_FACTOR',0.962),(6,'TRANSFORMER','APPARENT_KVA',401.5),(7,'TRANSFORMER','OIL_TEMP_C',65.4),
      (8,'LOAD','POWER_KW',126.3),(9,'PV','POWER_KW',61),(10,'PV','TODAY_KWH',468.9),(11,'STORAGE','POWER_KW',-20),
      (12,'STORAGE','SOC_PCT',68.6),(13,'STORAGE','AVAILABLE_KWH',972)) m(i, type, metric, v) ON m.type = n.type
    ON CONFLICT (node_id, metric) DO UPDATE SET last_value = excluded.last_value, last_text = NULL,
      last_quality = 'GOOD', last_collected_at = excluded.last_collected_at;
    UPDATE power_point_maps SET last_value = 0 WHERE metric = 'SWITCH' AND node_id = (SELECT id FROM power_nodes WHERE code = 'TIE')`)
}

async function open(page, username = 'dispatcher') {
  await page.goto('/#/power')
  await login(page, username, DEV_PASSWORD)
  await expect(page.getByRole('img', { name: '一次主接线图' })).toBeVisible()
}

test.beforeAll(() => {
  sql(`INSERT INTO power_minutely (minute_at, load_kw, grid_kw, pv_kw, storage_kw, quality)
    SELECT m, 800 + 60 * sin(i / 90.0), 700, 100 + 60 * sin(i / 90.0), 0, 'GOOD'
    FROM generate_series(date_trunc('minute', now() - interval '30 hours'), now(), interval '1 minute') WITH ORDINALITY g(m, i)
    ON CONFLICT DO NOTHING;
    INSERT INTO power_quality_records (node_id, measured_at, voltage_kv, frequency_hz, power_factor, thdu_pct, unbalance_pct, quality)
    SELECT id, now() - interval '10 minutes', 10.31, 50.02, 0.96, 4.35, 1.7, 'GOOD' FROM power_nodes WHERE code = 'M1' ON CONFLICT DO NOTHING;
    INSERT INTO transformer_hourly (node_id, hour_start, avg_kva, max_kva, max_oil_temp_c)
    SELECT id, date_trunc('hour', now()) - h * interval '1 hour', 380, 420, 66 FROM power_nodes, generate_series(1, 5) h
    WHERE code = 'TR1' ON CONFLICT DO NOTHING`)
})

test('看接线图、数字卡、曲线和电能质量', async ({ page }) => {
  const errors = watch(page)
  feed()
  await open(page)
  const card = (name) => page.locator('.pw-kpi', { hasText: name })
  await expect(card('关口功率因数')).toContainText('0.962')
  await expect(card('变压器负载率')).toContainText('— / —') // 容量没填就不算
  await expect(card('光伏今日发电')).toContainText('937.8')
  await expect(card('储能可放电量')).toContainText('972.0')
  // 382.1 × 2 + 61 × 2 − 20
  await expect(page.locator('.pw-now')).toContainText('866.2 kW')
  const line = page.getByRole('img', { name: '一次主接线图' })
  await expect(line).toContainText('充电 20.0 kW')
  await expect(line).toContainText('电量 68.6 %')
  await expect(page.getByText('4.35 %')).toHaveClass(/over/) // 10kV 限值 4%
  await expect(page.getByText('3.10 %')).toBeVisible()
  await checkPage(page)

  await page.getByRole('button', { name: '1#变压器' }).click()
  const box = page.getByRole('dialog', { name: '1#变压器' })
  await expect(box).toContainText('401.5 kVA')
  await expect(box.locator('canvas')).toBeVisible()
  await checkPage(page)
  await box.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '母联' }).click()
  await expect(page.getByRole('dialog')).toContainText('分闸')
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()

  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)
  expect(errors).toEqual([])
})

test('读数断了显示横线和原因，不留旧数', async ({ page }) => {
  const errors = watch(page)
  feed('10 minutes')
  await open(page)
  await expect(page.locator('.pw-now')).toContainText('园区负荷—')
  await page.getByRole('button', { name: '研发中心', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('超过 5 分钟没有新读数')
  await checkPage(page)
  expect(errors).toEqual([])
})

test('新建、刷新还在、下发失败有提示、取消', async ({ page }) => {
  const errors = watch(page, [api(400), api(422), api(503)])
  feed()
  await open(page)
  const tomorrow = day(1)
  await page.getByRole('button', { name: '新建充放电计划' }).click()
  const box = page.getByRole('dialog', { name: '新建充放电计划' })
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('请填功率')).toBeVisible()
  await box.getByLabel(/^功率/).fill('200')
  await box.getByLabel(/^开始时间/).fill(tomorrow + 'T15:00')
  await box.getByLabel(/^结束时间/).fill(tomorrow + 'T15:30')
  await box.getByLabel(/^最低电量/).fill('20')
  await box.getByLabel(/^最高电量/).fill('90')
  await box.getByRole('button', { name: '保存' }).dblclick()
  await expect(box).toBeHidden()

  await page.reload()
  await page.getByLabel('计划日期').fill(tomorrow)
  const row = page.locator('.pw-plan')
  await expect(row).toHaveCount(1) // 连点两下也只有一条
  await expect(row).toContainText('15:00–15:30')
  await expect(row).toContainText('放电 200.0 kW')
  await expect(row).toContainText('待下发')
  await row.getByRole('button', { name: /查看/ }).click()
  await expect(page.getByRole('dialog')).toContainText('赵敏')
  await checkPage(page)
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()

  await page.route('**/confirm', (r) => r.fulfill({ status: 503, json: { code: 50301, message: '储能系统没有响应', data: null, traceId: 'abc' } }))
  await row.getByRole('button', { name: '下发' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '下发' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('储能系统没有响应')
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()

  await row.getByRole('button', { name: '取消' }).click()
  await page.getByLabel(/^取消原因/).fill('明天停电检修')
  await page.getByRole('button', { name: '取消计划' }).click()
  await expect(row).toContainText('已取消')
  await expect(row.getByRole('button', { name: '下发' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('接口断开能重试', async ({ page }) => {
  watch(page)
  feed()
  await page.route('**/api/v1/power/realtime', (r) => r.abort())
  await page.goto('/#/power')
  await login(page, 'dispatcher', DEV_PASSWORD)
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/power/realtime')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('img', { name: '一次主接线图' })).toBeVisible()
})

test('接线图取不到时，电能质量也报错，能重试', async ({ page }) => {
  watch(page)
  feed()
  await page.route('**/api/v1/power/topology', (r) => r.abort())
  await page.goto('/#/power')
  await login(page, 'dispatcher', DEV_PASSWORD)
  const quality = page.locator('.card', { hasText: '电能质量' })
  await expect(quality.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await expect(quality.getByText('暂无数据')).toHaveCount(0)
  await page.unroute('**/api/v1/power/topology')
  await quality.getByRole('button', { name: '重试' }).click()
  await expect(quality.getByText('电压偏差')).toBeVisible()
})

test('领导只能看，安保看不到供配电', async ({ page }) => {
  const errors = watch(page)
  await open(page, 'leader')
  await expect(page.getByRole('button', { name: '新建充放电计划' })).toHaveCount(0)
  await page.context().clearCookies()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await login(page, 'guard', DEV_PASSWORD)
  await expect(page.getByText('没有权限看这一页')).toBeVisible()
  await expect(page.getByRole('link', { name: '供配电' })).toHaveCount(0)
  expect((await page.request.get('/api/v1/power/realtime')).status()).toBe(403)
  expect(errors).toEqual([])
})
