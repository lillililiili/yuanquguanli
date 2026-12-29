// P20 园区大屏。5 分钟读数直接写进 M06 自己的表，收读数的过程由后端测
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const SLOT = `to_timestamp(floor(extract(epoch FROM now()) / 300) * 300)`

const clean = () => sql(`DELETE FROM energy_slots; DELETE FROM energy_hourly; DELETE FROM power_minutely; DELETE FROM parking_sessions;
  UPDATE power_point_maps SET last_value = NULL, last_collected_at = NULL;
  DELETE FROM access_records; UPDATE parking_spaces SET status = 'FREE';
  TRUNCATE work_order_logs, work_orders, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE`)

/** 5 栋楼每层 5 分钟走 1 度，就是 12 kW；综合办公楼 1 层一小时前断过 10 分钟 */
function feed() {
  clean()
  sql(`INSERT INTO energy_slots (meter_id, slot_start, end_reading, end_at)
    SELECT m.id, ${SLOT} - i * interval '5 minutes', (1000 - i) / m.ratio, ${SLOT} - i * interval '5 minutes' + interval '4 minutes'
    FROM energy_meters m, generate_series(1, 98) i WHERE m.scope = 'FLOOR';
    DELETE FROM energy_slots s USING energy_meters m, floors f, buildings b WHERE m.id = s.meter_id AND f.id = m.floor_id AND b.id = f.building_id
      AND b.code = 'B1' AND f.floor_no = 1 AND s.slot_start IN (${SLOT} - interval '60 minutes', ${SLOT} - interval '65 minutes');
    INSERT INTO power_minutely (minute_at, load_kw, grid_kw, pv_kw, quality)
      SELECT m, 780, 700, 80, 'GOOD' FROM generate_series(date_trunc('minute', now() - interval '9 hours'), now(), interval '1 minute') m ON CONFLICT DO NOTHING;
    INSERT INTO power_point_maps (node_id, metric, point_id, last_value, last_quality, last_collected_at)
      SELECT n.id, 'POWER_KW', 800000 + n.id * 20, m.v, 'GOOD', now()
      FROM power_nodes n JOIN (VALUES ('METER', 350), ('PV', 40), ('STORAGE', 0)) m(type, v) ON m.type = n.type
      ON CONFLICT (node_id, metric) DO UPDATE SET last_value = excluded.last_value, last_quality = 'GOOD', last_collected_at = now()`)
}

function addEvent(no, title, { category = 'ENERGY', level = 'IMPORTANT', minutes = 30, building = 'B2', floor = 3 } = {}) {
  sql(`INSERT INTO events (event_no, title, category, level, source, dedup_key, occurred_at, building_id, floor_id, building_name_snapshot, floor_name_snapshot)
    SELECT '${no}', '${title}', '${category}', '${level}', 'SUBSYSTEM', '${no}', now() - interval '${minutes} minutes', b.id, f.id, b.name, f.name
    FROM buildings b JOIN floors f ON f.building_id = b.id AND f.floor_no = ${floor} WHERE b.code = '${building}'`)
}

const pin = (page, code) => page.locator(`.sc-pin[data-target=${code}]`)
const rank = (page, name) => page.locator('.sc-ranks button', { hasText: name })
const show = async (page, username = 'dispatcher', path = '') => {
  await page.goto('/#/screen' + path)
  await login(page, username, DEV_PASSWORD)
  await expect(pin(page, 'B1')).toBeVisible()
}
/** 切走再切回来会马上取一次数，测试里不用等下一轮 */
const refresh = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))

test.afterAll(clean)

test('没有数据时显示横线，不编数字', async ({ page }) => {
  const errors = watch(page)
  clean()
  await show(page)
  await expect(rank(page, '综合办公楼')).toContainText('—')
  await expect(pin(page, 'PK')).toContainText('未接入')
  await expect(page.getByText('没有待处理告警')).toBeVisible()
  await expect(page.locator('.sc-kpis button', { hasText: '实时负荷' })).toContainText('—')
  await page.getByRole('button', { name: '智慧停车' }).click()
  await expect(page.getByText('停车系统未接入')).toBeVisible()
  await page.getByRole('button', { name: '楼层分解' }).click()
  await expect(page.locator('.sf-deck')).toHaveCount(12)
  await checkPage(page)
  expect(errors).toEqual([])
})

test('回放只改负荷和用电，没读数的时刻断开', async ({ page }) => {
  const errors = watch(page)
  feed()
  await show(page)
  await expect(pin(page, 'B1')).toContainText('144.0 kW') // 12 层
  await expect(rank(page, '职工食堂')).toContainText('24.0 kW')
  await expect(pin(page, 'P1')).toContainText('—') // 没装楼层表
  const bar = page.getByLabel('负荷回放时间')
  const last = Number(await bar.getAttribute('max'))
  const back = page.getByRole('button', { name: '回到当前' })
  await bar.fill(String(last - 11)) // 一小时前
  await expect(back).toBeVisible()
  await expect(pin(page, 'B1')).toContainText('—')
  await expect(pin(page, 'B2')).toContainText('96.0 kW')
  await expect(page.locator('.sc-kpis button', { hasText: '实时负荷' })).toContainText('780.0')
  await back.click()
  await expect(pin(page, 'B1')).toContainText('144.0 kW')
  await page.getByRole('button', { name: '播放负荷变化' }).click()
  await expect(page.getByRole('button', { name: '暂停回放' })).toBeVisible()
  await expect(back).toBeVisible()
  await expect(page.getByRole('button', { name: '播放负荷变化' })).toBeVisible({ timeout: 25_000 }) // 放完自己停在当前
  await expect(pin(page, 'B1')).toContainText('144.0 kW')
  await checkPage(page)
  expect(errors).toEqual([])
})

test('告警点一下在图上定位，再点进事件，能回到大屏前的页面', async ({ page }) => {
  const errors = watch(page)
  feed()
  addEvent('EV-E2E-901', '空调用电突增')
  addEvent('EV-E2E-902', '烟感报警', { category: 'FIRE', level: 'URGENT', building: 'B4', floor: 2, minutes: 10 })
  await show(page, 'dispatcher', '/power')
  const alert = page.locator('.sc-alerts button', { hasText: '空调用电突增' })
  await expect(page.locator('.sc-kpis button', { hasText: '待处理告警' })).toContainText('2')
  await alert.click()
  await expect(pin(page, 'B2')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.sc-floorbox h3')).toHaveText('研发中心·3F')
  await page.getByRole('button', { name: '综合态势' }).click()
  await expect(pin(page, 'B4')).toContainText('1 条告警')
  await checkPage(page)
  await page.getByRole('button', { name: '安防消防' }).click()
  await expect(alert).toHaveCount(0)
  await expect(pin(page, 'B2')).toContainText('没有告警')
  await expect(pin(page, 'B4')).toContainText('1 条告警')
  await page.locator('.sc-alerts button', { hasText: '烟感报警' }).click()
  await page.locator('.sc-alerts button', { hasText: '查看事件' }).click()
  await expect(page).toHaveURL(/#\/events\/pending\/\d+/)
  await expect(page.getByRole('heading', { name: '烟感报警' })).toBeVisible()
  await page.goBack()
  await page.getByRole('button', { name: '返回平台' }).click()
  await expect(page).toHaveURL(/#\/power$/)
  await page.getByTitle('园区大屏', { exact: true }).click()
  await expect(page).toHaveURL(/#\/screen\/power$/)
  expect(errors).toEqual([])
})

test('安防图层两边告警数一样；选中的告警时间看得全', async ({ page }) => {
  const errors = watch(page)
  feed()
  addEvent('EV-E2E-905', '环境温度过高', { category: 'ENVIRONMENT', building: 'B1', minutes: 0 })
  sql(`UPDATE events SET room_name_snapshot = '综合调度运行检修办公室' WHERE event_no = 'EV-E2E-905';
    DELETE FROM device_states;
    INSERT INTO device_states (device_id, connection, display_status) SELECT id, CASE WHEN n = 1 THEN 'OFFLINE' ELSE 'ONLINE' END, CASE WHEN n = 1 THEN 'OFFLINE' ELSE 'ONLINE' END
      FROM (SELECT id, row_number() OVER (ORDER BY id) n FROM devices WHERE deleted_at IS NULL LIMIT 7) d`)
  await page.setViewportSize({ width: 1366, height: 768 })
  await show(page)
  await expect(page.locator('.sc-kpis button', { hasText: '设备在线率' })).toContainText('0.5 %') // 接口只给一位小数，和其他页面一样
  await page.locator('.sc-alerts button').click()
  const time = page.locator('.sc-alerts time')
  await expect(time).toHaveText(/\d\d:\d\d:\d\d/)
  expect(await time.evaluate((e) => e.getBoundingClientRect().right <= e.parentElement.getBoundingClientRect().right + 1)).toBe(true)
  await page.getByRole('button', { name: '安防消防' }).click()
  await expect(pin(page, 'B1')).toContainText('没有告警')
  await expect(page.locator('.sc-floor-kpis')).toContainText('安防消防告警0 条')
  await checkPage(page)
  sql('DELETE FROM device_states')
  expect(errors).toEqual([])
})

test('断网留着上一次的数，通了自己恢复', async ({ page }) => {
  const errors = watch(page, [/ERR_FAILED|ERR_INTERNET/])
  feed()
  await show(page)
  await expect(pin(page, 'B1')).toContainText('144.0 kW')
  await page.route('**/api/v1/**', (r) => r.abort())
  await refresh(page)
  await expect(page.getByRole('status').filter({ hasText: '数据停在' })).toBeVisible()
  await expect(pin(page, 'B1')).toContainText('144.0 kW')
  await expect(page.locator('.sc-kpis button', { hasText: '实时负荷' })).toContainText('780.0')
  addEvent('EV-E2E-903', '断网时发生的事件')
  await page.unroute('**/api/v1/**')
  await refresh(page)
  await expect(page.getByText('数据停在')).toHaveCount(0)
  await expect(page.locator('.sc-alerts')).toContainText('断网时发生的事件')
  expect(errors).toEqual([])
})

test('停车分区和车位图、楼层剖视', async ({ page }) => {
  const errors = watch(page)
  feed()
  sql(`INSERT INTO access_records (source, source_record_no, gate_id, gate_name_snapshot, direction, subject_type, plate_no, method, result, passed_at, received_at)
    SELECT 'PARKING', 'E2E-SCREEN', id, name, 'IN', 'VEHICLE', '鲁A00001', 'PLATE', 'PASSED', now(), now() FROM gates ORDER BY id LIMIT 1;
    UPDATE parking_spaces SET status = 'OCCUPIED' WHERE id IN (SELECT id FROM parking_spaces WHERE zone = 'A' ORDER BY space_no LIMIT 10)`)
  await show(page)
  await expect(pin(page, 'PK')).toContainText('空余 470 位')
  await pin(page, 'PK').click()
  await page.locator('.sc-parking button', { hasText: 'A 区' }).click()
  await expect(page.locator('.sc-spaces .occupied')).toHaveCount(10)
  await expect(page.locator('.sc-spaces button')).toHaveCount(160)
  await expect(page.locator('.sc-shell')).not.toContainText('鲁A') // 大屏上不露车牌
  await page.getByRole('button', { name: '关闭' }).click()
  await page.locator('.sc-modes').getByRole('button', { name: '室内剖视' }).click()
  await page.locator('.sf-room', { hasText: '会议室' }).first().click()
  await expect(page.locator('.sf-choices strong')).toContainText('会议室')
  await checkPage(page)
  await page.locator('.sf-device').first().click()
  await expect(page).toHaveURL(/#\/ops\/devices\/\d+/)
  expect(errors).toEqual([])
})

test('只有首页权限的人能看，点不进别的页面', async ({ page }) => {
  const errors = watch(page)
  feed()
  addEvent('EV-E2E-904', '门禁离线', { category: 'SECURITY' })
  await show(page, 'viewer')
  await expect(pin(page, 'B1')).toContainText('144.0 kW')
  await expect(page.locator('.sc-kpis button:enabled')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '室内剖视' })).toHaveCount(0)
  for (const name of ['能源管理', '全部']) await expect(page.locator('.sc-inline', { hasText: name })).toHaveCount(0)
  const alert = page.locator('.sc-alerts button', { hasText: '门禁离线' })
  await alert.click()
  await alert.click()
  await expect(page).toHaveURL(/#\/screen/)
  await expect(alert).toContainText('待研判')
  expect(errors).toEqual([])
})

test('没有首页权限的人打不开', async ({ page }) => {
  const errors = watch(page, [api(403)])
  await page.goto('/#/screen')
  await login(page, 'maintainer', DEV_PASSWORD)
  await expect(page.locator('.sc-shell')).toHaveCount(0)
  expect(errors).toEqual([])
})
