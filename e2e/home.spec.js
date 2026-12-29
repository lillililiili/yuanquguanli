// P02 综合态势。各模块的数由后端各自的用例测，这里看对不对得上、能不能点、断了怎么办
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const clean = () => sql(`TRUNCATE work_order_logs, work_orders, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE;
  DELETE FROM energy_hourly; DELETE FROM energy_daily; DELETE FROM power_minutely; DELETE FROM access_hourly; DELETE FROM access_records; DELETE FROM device_states;
  UPDATE power_point_maps SET last_value = NULL, last_quality = NULL, last_collected_at = NULL`)
test.beforeEach(clean)
test.afterAll(clean)

const building = (code) => sql(`SELECT id FROM buildings WHERE code = '${code}' AND deleted_at IS NULL`)
const addEvent = (no, title, category, level, code) => sql(`
  INSERT INTO events (event_no, title, category, level, source, dedup_key, building_id, building_name_snapshot, occurred_at)
  SELECT 'E2E-HM${no}', '${title}', '${category}', '${level}', 'MANUAL', 'e2e-hm${no}', id, name, now() - ${no} * interval '1 minute' FROM buildings WHERE code = '${code}'`)

/** 今天的用电，现在负荷 780 kW，昨天一直是 750 kW */
const feed = () => sql(`
  INSERT INTO energy_daily (meter_id, stat_date, energy_kwh, quality, category_snapshot, building_id_snapshot, building_name_snapshot, carbon_factor_snapshot, carbon_kg)
  SELECT m.id, (now() AT TIME ZONE 'Asia/Shanghai')::date, x.kwh, 'GOOD', m.category, m.building_id, b.name, 0.5, x.kwh * 0.5
  FROM energy_meters m LEFT JOIN buildings b ON b.id = m.building_id
    CROSS JOIN LATERAL (SELECT CASE m.scope WHEN 'PARK' THEN 8000 WHEN 'FLOOR' THEN 250 ELSE 50 END AS kwh) x WHERE m.deleted_at IS NULL;
  UPDATE power_point_maps p SET last_value = CASE n.type WHEN 'METER' THEN 390 ELSE 0 END, last_quality = 'GOOD', last_collected_at = now()
  FROM power_nodes n WHERE n.id = p.node_id AND p.metric = 'POWER_KW' AND n.type IN ('METER', 'PV', 'STORAGE');
  INSERT INTO power_minutely (minute_at, load_kw, quality)
  SELECT m, CASE WHEN m > now() - interval '12 hours' THEN 780 ELSE 750 END, 'GOOD'
  FROM generate_series(date_trunc('minute', now() - interval '25 hours'), now(), interval '1 minute') m`)

async function open(page, username = 'dispatcher') {
  await page.goto('/')
  await login(page, username, DEV_PASSWORD)
  await expect(page.locator('.hm-page')).toBeVisible() // 登录后第一个页面就是它
}
const card = (page, label) => page.locator('.kpi', { hasText: label })
const spot = (page, id) => page.locator(`[data-spot="${id}"]`)
const layer = (page, name) => page.locator('.map-layers').getByRole('button', { name }).click()

test('数对得上，五个图层都能看，点楼栋和告警跳过去', async ({ page }) => {
  const errors = watch(page)
  feed()
  addEvent(1, '走廊烟感温度过高', 'FIRE', 'URGENT', 'B3')
  addEvent(2, '照明没按时关闭', 'ENERGY', 'NORMAL', 'B2')
  sql(`INSERT INTO device_states (device_id, connection, display_status)
    SELECT id, CASE WHEN point_code LIKE '%CAM1' THEN 'ONLINE' ELSE 'OFFLINE' END, CASE WHEN point_code LIKE '%CAM1' THEN 'ONLINE' ELSE 'OFFLINE' END
    FROM devices WHERE category = 'CAMERA' AND building_id = ${building('B1')}`)
  await open(page)
  await expect(card(page, '今日用电量')).toContainText('8,000.0')
  await expect(card(page, '实时负荷')).toContainText('较昨日同期↑4.0%')
  await expect(card(page, '今日碳排放')).toContainText('4.00')
  const total = Number(sql('SELECT count(*) FROM devices WHERE deleted_at IS NULL')).toLocaleString('en-US')
  await expect(card(page, '设备在线率')).toContainText(`/ ${total} 台`)
  await expect(page.locator('#home-alerts .tag').first()).toHaveText('2')
  await expect(page.locator('#home-alerts .al').first()).toContainText('走廊烟感温度过高')
  await expect(spot(page, 'B3')).toHaveClass(/hot/)
  await expect(spot(page, 'B2')).not.toHaveClass(/hot|mid/)
  await checkPage(page)

  await layer(page, '能耗')
  await expect(spot(page, 'B3')).toContainText('1,250 kWh') // 5 层，每层 250
  await expect(spot(page, 'B3')).not.toHaveClass(/hot/) // 消防事件不标在能耗图层
  await expect(spot(page, 'P1')).toContainText('未装表')
  await layer(page, '安防')
  await expect(spot(page, 'B1')).toContainText(sql(`SELECT count(*) FILTER (WHERE point_code LIKE '%CAM1') || '/' || count(*) FROM devices
    WHERE category = 'CAMERA' AND building_id = ${building('B1')} AND deleted_at IS NULL`))
  await expect(spot(page, 'B2')).toContainText('未接入')
  await checkPage(page)
  await layer(page, '消防')
  await expect(spot(page, 'B3')).toHaveClass(/hot/)
  await layer(page, '通行')
  await expect(spot(page, 'GATE')).toContainText('暂无数据')
  await expect(spot(page, 'PK')).toContainText('空闲充电位')
  await checkPage(page)

  for (const [name, days] of [['近 7 日', 7], ['近 30 日', 30]]) {
    const answer = page.waitForResponse(/load-daily/)
    await page.getByRole('button', { name }).click()
    expect((await (await answer).json()).data.items).toHaveLength(days)
    await expect(page.locator('#home-load canvas')).toBeVisible()
  }
  await spot(page, 'B1').click()
  await expect(page).toHaveURL(new RegExp(`#/twin/${building('B1')}$`))
  await page.goBack()
  await page.locator('#home-alerts .al').first().click()
  await expect(page).toHaveURL(new RegExp(`#/events/pending/${sql("SELECT id FROM events WHERE event_no = 'E2E-HM1'")}`))
  await expect(page.getByRole('heading', { name: '走廊烟感温度过高' })).toBeVisible()
  expect(errors).toEqual([])
})

test('来了新事件，列表和地图自己变，不用刷新', async ({ page }) => {
  const errors = watch(page)
  await open(page)
  await expect(page.getByText('没有未归档的事件')).toBeVisible()
  await expect(spot(page, 'B4')).not.toHaveClass(/hot/)
  const me = await (await page.request.get('/api/v1/auth/me')).json()
  const res = await page.request.post('/api/v1/events', {
    headers: { 'X-CSRF-Token': me.data.csrfToken, 'Idempotency-Key': crypto.randomUUID() },
    data: { title: '教室漏水', category: 'DEVICE', level: 'URGENT', buildingId: building('B4'), occurredAt: new Date().toISOString() },
  })
  expect((await res.json()).code).toBe(0)
  await expect(page.locator('#home-alerts .al')).toContainText('教室漏水', { timeout: 5000 })
  await expect(spot(page, 'B4')).toHaveClass(/hot/)
  expect(errors).toEqual([])
})

test('地图能放大、拖动、全屏、藏起点位', async ({ page }) => {
  const errors = watch(page)
  await open(page)
  const map = page.getByRole('region', { name: '园区地图' })
  const at = async () => Math.round((await spot(page, 'E1').boundingBox()).x)
  await expect(spot(page, 'E1')).toBeVisible()
  const first = await at()
  await expect(map.getByRole('button', { name: '缩小' })).toBeDisabled()
  await map.getByRole('button', { name: '放大' }).click()
  expect(await at()).not.toBe(first)
  const zoomed = await at()
  const box = await map.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height * 0.6, { steps: 4 })
  await page.mouse.up()
  expect(await at()).toBe(zoomed - 60)
  await map.getByRole('button', { name: '复位' }).click()
  expect(await at()).toBe(first)

  await map.getByRole('button', { name: '地图全屏' }).click()
  expect((await map.boundingBox()).width).toBeGreaterThan(box.width)
  await page.keyboard.press('Escape')
  await expect(map.getByRole('button', { name: '地图全屏' })).toBeVisible()
  await map.getByRole('button', { name: '园区' }).first().click()
  await map.getByRole('button', { name: '隐藏点位' }).click()
  await expect(map.locator('.park-point')).toHaveCount(0)
  await map.getByRole('button', { name: '地图信息' }).click()
  await expect(map.getByText('不是本园区的实景')).toBeVisible()
  expect(errors).toEqual([])
})

test('只读用户能看不能点；接口断开能重试', async ({ page }) => {
  const errors = watch(page, [api(500)])
  feed()
  addEvent(1, '走廊烟感温度过高', 'FIRE', 'URGENT', 'B3')
  const broken = new Set(['overview/map', 'overview/home', 'energy/summary', 'energy/by-category'])
  await page.route(/\/api\/v1\/(overview|energy)\//, (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1/', '')
    return broken.has(path) ? route.fulfill({ status: 500, json: { code: 50000, message: '系统出错' } }) : route.continue()
  })
  await open(page, 'viewer')
  await expect(page.locator('.park-fail')).toContainText('系统出错')
  await expect(page.locator('#home-share')).toContainText('系统出错')
  await expect(card(page, '今日用电量')).toContainText('—')
  await expect(card(page, '实时负荷')).toContainText('780.0') // 别的数不受影响
  await checkPage(page)
  broken.clear()
  await page.locator('.park-fail').getByRole('button', { name: '重试' }).click()
  await page.locator('#home-share').getByRole('button', { name: '重试' }).click()
  await page.locator('#home-alerts').getByRole('button', { name: '重试' }).click()
  await card(page, '今日用电量').getByRole('button', { name: '没取到，重试' }).click()
  await expect(card(page, '今日用电量')).toContainText('8,000.0')
  await expect(page.locator('#home-share li')).toHaveCount(4)
  await expect(page.locator('#home-alerts .al')).toHaveCount(1)
  await expect(spot(page, 'B3')).toHaveClass(/hot/)
  await expect(page.locator('a.kpi, a.al, a.link, button.park-point')).toHaveCount(0)
  await checkPage(page)
  expect(errors).toEqual([])
})
