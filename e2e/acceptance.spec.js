// 整体验收 docs/04 第一部分。跨模块、换人接力的在这里，单个页面的在各自的文件里，对照见 docs/04
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import mqtt from 'mqtt'
import { startSimulator } from '../tools/device-simulator/index.mjs'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

const PHONE = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
const PNG = { name: '现场.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }
const EXPORT_RIGHT = `role_permissions WHERE permission_code = 'data:export' AND role_id = (SELECT id FROM roles WHERE code = 'MAINTAINER')`

const clean = () => sql(`
  SET client_min_messages = warning;
  TRUNCATE work_order_logs, work_orders, maintenance_plans, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events, event_rules CASCADE;
  DELETE FROM files WHERE biz_type = 'work_order';
  DELETE FROM ${EXPORT_RIGHT};
  DELETE FROM device_locations WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'ACC-%');
  DELETE FROM devices WHERE asset_no LIKE 'ACC-%';
  UPDATE users SET status = 'ENABLED', real_name = '张伟', department_id = (SELECT id FROM departments WHERE name = '运维一班' AND deleted_at IS NULL) WHERE username = 'maintainer';
  UPDATE users SET status = 'ENABLED' WHERE username = 'guard'`)
test.beforeEach(clean)
test.afterAll(clean)

const building = () => sql(`SELECT id FROM buildings WHERE name = '1号配电房' AND deleted_at IS NULL`)

async function enter(browser, username, path = '/#/events', options = {}) {
  const page = await (await browser.newContext(options)).newPage()
  await page.goto(path)
  await login(page, username, username === ADMIN.username ? ADMIN.password : DEV_PASSWORD)
  await expect(page.locator('input[name=password]')).toHaveCount(0)
  return page
}
/** 用这个人的登录状态调接口 */
async function call(page, method, path, data) {
  const headers = {}
  if (method !== 'GET') {
    headers['X-CSRF-Token'] = (await (await page.request.get('/api/v1/auth/me')).json()).data.csrfToken
    headers['Idempotency-Key'] = randomUUID()
  }
  return (await page.request.fetch('/api/v1' + path, { method, data, headers })).json()
}
async function ok(page, method, path, data) {
  const r = await call(page, method, path, data)
  expect(r.code, `${method} ${path} ${r.message}`).toBe(0)
  return r.data
}
async function register(page, title) {
  await page.getByRole('button', { name: '登记事件' }).click()
  const box = page.getByRole('dialog', { name: '登记事件' })
  await box.getByLabel(/^事件名称/).fill(title)
  await box.getByLabel(/^类别/).selectOption('设备')
  await box.getByLabel(/^等级/).selectOption('重要')
  await box.getByLabel(/^楼栋/).selectOption('1号配电房')
  return box
}
/** 走接口把事件派给张伟，返回 { event, order } */
async function dispatched(page, event) {
  let e = await ok(page, 'POST', `/events/${event.id}/analysis`, { riskLevel: 'HIGH', summary: '要到现场看', causes: [], suggestions: [], version: event.version })
  const worker = Number(sql(`SELECT id FROM users WHERE username = 'maintainer'`))
  e = await ok(page, 'POST', `/events/${e.id}/notify`, { receiverIds: [worker], version: e.version })
  e = await ok(page, 'POST', `/events/${e.id}/dispatch`, { assigneeId: worker, content: '到现场看', version: e.version })
  return { event: e, orderId: sql(`SELECT id FROM work_orders WHERE event_id = ${e.id}`) }
}
/** 导出文件第一张表的内容，每行 { A: '…', B: … }，数字单元格是数字，不算表头 */
async function sheet(download) {
  const path = await (await download).path()
  const xml = execFileSync('unzip', ['-p', path, 'xl/worksheets/sheet1.xml'], { encoding: 'utf8' })
  return [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].slice(1).map(([, row]) => Object.fromEntries(
    [...row.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>(.*?)<\/c>/gs)].map(([, col, attrs, body]) => {
      const v = /<v>(.*?)<\/v>/.exec(body)?.[1]
      return [col, /t="(s|str|inlineStr)"/.test(attrs) ? body.replace(/<[^>]+>/g, '') : Number(v)]
    })))
}

test('A1 A2 A3 登记、派单、手机处置、复核退回再交、归档，换谁看都一样', async ({ browser }) => {
  test.setTimeout(90_000)
  const duty = await enter(browser, 'dispatcher')
  const errors = watch(duty)
  const box = await register(duty, '水泵房漏水')
  await box.getByRole('button', { name: '登记', exact: true }).click()
  await expect(box).toBeHidden()
  await duty.reload()
  const head = duty.locator('.ev-head')
  await expect(head).toContainText('水泵房漏水')
  const eventNo = (await head.innerText()).match(/EV-?[\w-]*\d+/)[0]

  // 换个无痕窗口、换个人看，内容一样
  const leader = await enter(browser, 'leader')
  await expect(leader.locator('.ev-head')).toContainText(eventNo)
  await expect(leader.locator('.ev-head')).toContainText('1号配电房')

  await duty.getByRole('radio', { name: '高' }).check()
  await duty.getByLabel(/^结论/).fill('阀门垫片老化')
  await duty.getByRole('button', { name: '保存研判' }).click()
  await duty.getByRole('checkbox', { name: /张伟/ }).check()
  await duty.getByRole('button', { name: '通知 1 人' }).click()
  await duty.getByRole('radio', { name: /张伟/ }).check()
  await duty.getByLabel('处置要求').fill('关阀后换垫片')
  await duty.getByRole('button', { name: '确认派单' }).click()
  const orderNo = (await duty.getByText(/^WO-\d{8}-\d+$/).textContent()).trim()

  const phone = await enter(browser, 'maintainer', '/', PHONE)
  const phoneErrors = watch(phone)
  await phone.getByRole('button', { name: /水泵房漏水/ }).click()
  await expect(phone.getByText(orderNo)).toBeVisible()
  await expect(phone.getByText('关阀后换垫片')).toBeVisible()
  await phone.getByRole('button', { name: '接单', exact: true }).click()
  await phone.getByRole('button', { name: '我已到场' }).click()
  await phone.getByLabel(/^处置结果/).fill('换了垫片')
  await phone.getByLabel('从相册选').setInputFiles([PNG])
  await phone.getByRole('button', { name: '提交结果' }).click()
  await expect(phone.locator('.mo-detail .tag').first()).toHaveText('待复核')

  await expect(head).toContainText('待复核') // 调度的页面没刷新
  await expect(duty.getByText('换了垫片').first()).toBeVisible()
  await expect(duty.locator('.ev-photos img')).toHaveCount(1) // 复核时照片只放一处
  await duty.getByLabel(/^复核意见/).fill('还在渗水')
  await duty.getByRole('button', { name: '退回重做' }).click()
  await expect(head).toContainText('处置中')

  await phone.reload()
  await expect(phone.getByText('复核退回：还在渗水')).toBeVisible()
  await phone.getByLabel(/^处置结果/).fill('又换了阀芯')
  await phone.getByRole('button', { name: '提交结果' }).click()
  await expect(phone.getByRole('button', { name: '提交结果' })).toHaveCount(0)
  await duty.getByRole('button', { name: '复核通过' }).click()
  await duty.getByRole('button', { name: '归档，之后不能再改' }).click()
  await expect(head).toContainText('已归档')
  await expect(duty.locator('.ev-history .ev-photos img')).toHaveCount(1)

  // 三个人看到的单号、状态、负责人一样
  await leader.goto('/#/ops/orders')
  const row = leader.locator('tbody tr', { hasText: orderNo })
  await expect(row).toContainText('张伟')
  await expect(row).toContainText('已完成')
  await phone.reload()
  await expect(phone.getByText(orderNo)).toBeVisible()
  await expect(phone.getByText('又换了阀芯').first()).toBeVisible()
  await leader.goto('/#/events/history')
  await expect(leader.locator('.ev-head')).toContainText(eventNo)
  expect(errors).toEqual([])
  expect(phoneErrors).toEqual([])
  for (const p of [duty, leader, phone]) await p.context().close()
})

test('A4 别人的工单在列表、统计、导出、附件、推送里都看不到，直接打开也不行', async ({ browser }) => {
  sql(`INSERT INTO role_permissions (role_id, permission_code) SELECT id, 'data:export' FROM roles WHERE code = 'MAINTAINER'`) // 能导出，才验得出导出的内容
  const other = await enter(browser, 'maintainer2', '/')
  const pushed = []
  other.on('websocket', (ws) => ws.on('framereceived', (f) => pushed.push(String(f.payload))))
  await other.goto('/#/events')
  await other.reload()
  await expect(other.getByText('没有待处理的事件')).toBeVisible()
  await expect.poll(() => pushed.some((x) => x.includes('subscribed'))).toBe(true)

  const duty = await enter(browser, 'dispatcher')
  const { event, orderId } = await dispatched(duty, await ok(duty, 'POST', '/events', { title: '只给张伟的事件', category: 'DEVICE', level: 'URGENT', buildingId: building() }))
  const phone = await enter(browser, 'maintainer', '/', PHONE)
  await phone.getByRole('button', { name: /只给张伟的事件/ }).click()
  await phone.getByRole('button', { name: '接单', exact: true }).click()
  await phone.getByRole('button', { name: '我已到场' }).click()
  await phone.getByLabel(/^处置结果/).fill('处理好了')
  await phone.getByLabel('从相册选').setInputFiles([PNG])
  await phone.getByRole('button', { name: '提交结果' }).click()
  await expect(phone.getByRole('button', { name: '提交结果' })).toHaveCount(0)
  await expect.poll(async () => (await ok(phone, 'GET', '/work-orders/' + orderId)).files.length).toBe(1)
  const file = (await ok(phone, 'GET', '/work-orders/' + orderId)).files[0].url
  expect((await phone.request.get(file)).status()).toBe(200)

  expect((await other.request.get(file)).status()).toBe(404)
  expect((await call(other, 'GET', '/work-orders/' + orderId)).code).toBe(40401)
  expect((await call(other, 'GET', '/events/' + event.id)).code).toBe(40401)
  expect((await ok(other, 'GET', '/work-orders')).total).toBe(0)
  expect((await ok(other, 'GET', '/work-orders/counts')).total).toBe(0)
  expect((await ok(other, 'GET', '/events/counts')).total).toBe(0)
  expect(JSON.stringify(await ok(other, 'GET', '/work-orders/team'))).not.toContain('张伟')
  expect(JSON.stringify(await ok(other, 'GET', '/notifications'))).not.toContain('只给张伟')
  for (const path of ['/work-orders/export', '/events/export']) {
    const res = await other.request.get('/api/v1' + path)
    expect(res.status()).toBe(200)
    const saved = other.waitForEvent('download')
    await other.evaluate((url) => { const a = document.createElement('a'); a.href = url; a.click() }, '/api/v1' + path)
    expect(await sheet(saved)).toEqual([])
  }
  await other.goto('/#/ops/orders')
  await expect(other.getByText('还没有工单')).toBeVisible()
  await other.goto('/#/events/pending/' + event.id)
  await expect(other.getByText('只给张伟的事件')).toHaveCount(0)
  expect(pushed.join('\n')).not.toContain('只给张伟')
  expect(pushed.join('\n')).not.toContain(event.eventNo)
  for (const p of [other, duty, phone]) await p.context().close()
})

test('A5 停用账号，对方开着的页面马上退出，也不再收到推送', async ({ browser }) => {
  const other = await enter(browser, 'guard', '/#/events')
  let pushed = 0
  other.on('websocket', (ws) => ws.on('framereceived', () => pushed++))
  await other.reload()
  await expect.poll(() => pushed).toBeGreaterThan(0)
  const admin = await enter(browser, ADMIN.username, '/#/system/users')
  const row = admin.getByRole('row', { name: /guard/ })
  await row.getByRole('switch').click()
  await admin.getByRole('dialog').getByRole('button', { name: '停用' }).click()
  await expect(other.getByRole('heading', { name: '账号登录' })).toBeVisible({ timeout: 3000 }) // 对方什么都没点
  const before = pushed
  await ok(admin, 'POST', '/events', { title: '停用后的事件', category: 'SECURITY', level: 'URGENT', buildingId: building() })
  await other.waitForTimeout(1500)
  expect(pushed).toBe(before)
  expect((await other.request.get('/api/v1/events')).status()).toBe(401)
  await other.context().close()
  await admin.context().close()
})

test('A6 A12 改了人、部门和阈值，旧事件旧工单不变；补传的旧数据只进历史', async ({ browser }) => {
  test.setTimeout(90_000)
  sql(`INSERT INTO event_rules (name, category, level, condition, duration_seconds, enabled)
    VALUES ('验收用', 'ENERGY', 'URGENT', '{"pointCode":"oil_temp_c","operator":"GT","threshold":90,"unit":"℃","deviceCategory":"TRANSFORMER"}', 0, true)`)
  const sim = await startSimulator({ prefix: 'park-e2e', database: 'park_e2e', port: null })
  const gateway = await mqtt.connectAsync('mqtt://127.0.0.1:1883', { protocolVersion: 5, clientId: 'acc-' + randomUUID(), username: 'GW-BA', password: 'Park-dev-gateway' })
  try {
    // A6
    await sim.set('P1-TR2.oil_temp_c', 96)
    await expect.poll(() => sql('SELECT count(*) FROM events'), { timeout: 15_000 }).toBe('1')
    const admin = await enter(browser, ADMIN.username, '/#/events')
    await expect(admin.locator('.ev-head')).toContainText('干式变压器')
    const id = sql('SELECT id FROM events')
    const { orderId } = await dispatched(admin, await ok(admin, 'GET', '/events/' + id))
    const before = [await ok(admin, 'GET', '/events/' + id), await ok(admin, 'GET', '/work-orders/' + orderId)]
    expect(before[0]).toMatchObject({ triggerValue: 96, threshold: 90, assigneeName: '张伟' })

    const user = (await ok(admin, 'GET', '/users?keyword=maintainer')).items.find((u) => u.username === 'maintainer')
    const dept = sql(`SELECT id FROM departments WHERE name = '安保中队' AND deleted_at IS NULL`)
    await ok(admin, 'PUT', '/users/' + user.id, { username: 'maintainer', realName: '张大伟', departmentId: dept, roleCode: 'MAINTAINER' })
    const rule = (await ok(admin, 'GET', '/event-rules')).items[0]
    await ok(admin, 'PUT', '/event-rules/' + rule.id, { ...rule, condition: { ...rule.condition, threshold: 50 }, level: 'NORMAL' })
    const after = [await ok(admin, 'GET', '/events/' + id), await ok(admin, 'GET', '/work-orders/' + orderId)]
    expect(after).toEqual(before)
    await admin.reload()
    await expect(admin.locator('.ev-detail')).toContainText('90')
    await expect(admin.locator('.ev-detail')).toContainText('张伟')
    await expect(admin.getByText('张大伟')).toHaveCount(0)
    expect(sql(`SELECT assignee_dept_snapshot FROM events`)).toBe('运维一班')

    // A12
    const p = sim.points.find((x) => x.gateway === 'GW-BA')
    const device = sql(`SELECT id FROM devices WHERE point_code = '${p.point_code}' AND deleted_at IS NULL`)
    const state = () => sql(`SELECT connection || ' ' || display_status || ' ' || last_collected_at FROM device_states WHERE device_id = ${device}`)
    await expect.poll(state).toContain('ONLINE')
    sim.deviceOffline(p.point_code)
    sql(`UPDATE device_states SET connection = 'OFFLINE', display_status = 'OFFLINE', last_collected_at = now() - interval '2 days' WHERE device_id = ${device}`)
    const old = state()
    const at = new Date(Date.now() - 24 * 3600e3)
    at.setSeconds(0, 0)
    await gateway.publishAsync('park-e2e/GW-BA/readings', JSON.stringify({ messageNo: randomUUID(), items: [{ address: p.address, value: 21.5, quality: 'GOOD', collectedAt: at.toISOString() }] }), { qos: 1 })
    await expect.poll(() => sql(`SELECT count(*) FROM point_readings r JOIN device_points q ON q.id = r.point_id
      WHERE q.source_address = '${p.address}' AND r.collected_at = '${at.toISOString()}'`), { timeout: 15_000 }).toBe('1')
    await admin.waitForTimeout(1000)
    expect(state().split(' ').slice(0, 2)).toEqual(old.split(' ').slice(0, 2))
    const shown = await ok(admin, 'GET', '/devices/' + device)
    expect(shown.displayStatusText).toBe('离线')
    await admin.context().close()
  } finally {
    await gateway.endAsync()
    await sim.stop()
    await new Promise((r) => setTimeout(r, 2000)) // 等后端把收到的消息存完，再清掉模拟器留下的数
    sql(`TRUNCATE point_latest, device_states, point_readings, point_hourly, point_hours_dirty,
        energy_hourly, energy_daily, power_minutely, power_quality_records, transformer_hourly;
      UPDATE power_point_maps SET last_value = NULL, last_text = NULL, last_quality = NULL, last_collected_at = NULL;
      UPDATE gateways SET online = false, last_seen_at = NULL`)
  }
})

test('A7 停用设备后，同一编号能再建，旧工单还指向旧设备', async ({ browser }) => {
  const admin = await enter(browser, ADMIN.username, '/#/ops/devices')
  const body = { assetNo: 'ACC-PUMP-1', pointCode: 'ACC-PUMP-1', name: '旧水泵', category: 'PUMP', subsystemCode: 'BA', isKey: false, controllable: false }
  const old = await ok(admin, 'POST', '/devices', body)
  const worker = sql(`SELECT id FROM users WHERE username = 'maintainer'`)
  const order = await ok(admin, 'POST', '/work-orders', { type: 'INSPECTION', title: '旧水泵巡检', content: '听声音', deviceId: old.id, assigneeId: worker })
  await ok(admin, 'POST', `/work-orders/${order.id}/close`, { reason: '换新泵了', version: order.version })
  await admin.getByPlaceholder('编号 / 名称 / 型号').fill('ACC-PUMP')
  await admin.locator('.data-table tbody tr', { hasText: '旧水泵' }).click()
  await admin.getByRole('button', { name: '停用' }).click()
  await admin.getByRole('dialog').getByRole('button', { name: '停用' }).click()
  await expect(admin.getByText('没有找到')).toBeVisible()
  const fresh = await ok(admin, 'POST', '/devices', { ...body, name: '新水泵' })
  expect(fresh.id).not.toBe(old.id)
  await admin.reload()
  await expect(admin.locator('.data-table tbody tr')).toHaveCount(1)
  await expect(admin.locator('.data-table tbody tr')).toContainText('新水泵')
  expect(sql(`SELECT device_id FROM work_orders WHERE id = ${order.id}`)).toBe(String(old.id))
  await admin.goto('/#/ops/orders')
  await admin.getByRole('button', { name: '旧水泵巡检' }).click()
  await expect(admin.getByRole('dialog')).toContainText('旧水泵（ACC-PUMP-1）')
  await expect(admin.getByRole('dialog')).not.toContainText('新水泵')
  await admin.context().close()
})

test('A8 列表、统计、导出条数一样，负数能求和，空值是空的', async ({ browser }) => {
  sql(`INSERT INTO events (event_no, title, category, level, source, status, dedup_key, occurred_at, trigger_value_snapshot, unit_snapshot)
    SELECT 'EV-ACC-' || lpad(i::text, 2, '0'), '储能功率 ' || i, 'ENERGY', 'NORMAL', 'RULE', CASE WHEN i % 3 = 0 THEN 'PENDING_NOTIFY' ELSE 'PENDING_ANALYSIS' END, 'acc' || i,
      now() - i * interval '1 minute', CASE WHEN i % 10 = 0 THEN NULL WHEN i % 2 = 0 THEN -i ELSE i END, 'kW' FROM generate_series(1, 35) i;
    INSERT INTO events (event_no, title, category, level, source, status, dedup_key, occurred_at) VALUES ('EV-ACC-X', '别的类别', 'FIRE', 'NORMAL', 'RULE', 'PENDING_ANALYSIS', 'x', now())`)
  const page = await enter(browser, 'leader')
  await page.getByRole('button', { name: '能源', exact: true }).click()
  await expect(page.getByText('共 35 条')).toBeVisible()
  const cards = async () => [...(await page.getByLabel('各环节事件数').innerText()).matchAll(/\d+/g)].reduce((s, [n]) => s + +n, 0)
  await expect.poll(cards).toBe(35) // 统计和列表是两个请求，到得有先后
  expect((await ok(page, 'GET', '/events/counts?scope=OPEN&category=ENERGY')).total).toBe(35)
  const download = page.waitForEvent('download')
  await page.evaluate(() => { const a = document.createElement('a'); a.href = '/api/v1/events/export?scope=OPEN&category=ENERGY'; a.click() }) // 待处理页没有导出按钮，直接取同一条件
  const rows = await sheet(download)
  expect(rows).toHaveLength(35)
  const want = Array.from({ length: 35 }, (_, i) => i + 1).filter((i) => i % 10).reduce((s, i) => s + (i % 2 ? i : -i), 0)
  expect(rows.reduce((s, r) => s + (r.I ?? 0), 0)).toBe(want)
  expect(rows.filter((r) => !('I' in r))).toHaveLength(3)
  await page.context().close()
})

test('A9 断网时提交，连上再点，只有一条；后端存了但没等到回复，再点也只有一条', async ({ browser }) => {
  const page = await enter(browser, 'dispatcher')
  let box = await register(page, '断网时登记')
  await page.context().setOffline(true)
  await box.getByRole('button', { name: '登记', exact: true }).click()
  await expect(box.locator('.form-error')).toHaveText('连不上服务器，请检查网络后重试')
  await page.context().setOffline(false)
  await box.getByRole('button', { name: '登记', exact: true }).dblclick()
  await expect(box).toBeHidden()
  expect(sql(`SELECT count(*) FROM events WHERE title = '断网时登记'`)).toBe('1')

  box = await register(page, '没等到回复')
  await page.route('**/api/v1/events', async (r) => {
    await r.fetch()
    await r.abort()
  }, { times: 1 })
  await box.getByRole('button', { name: '登记', exact: true }).click()
  await expect(box.locator('.form-error')).toHaveText('连不上服务器，请检查网络后重试')
  expect(sql(`SELECT count(*) FROM events WHERE title = '没等到回复'`)).toBe('1')
  await box.getByRole('button', { name: '登记', exact: true }).click()
  await expect(box).toBeHidden()
  expect(sql(`SELECT count(*) FROM events WHERE title = '没等到回复'`)).toBe('1')
  await page.context().close()
})

test('A11 在第二个页签查询、清空、出错重试，不跳回第一个页签', async ({ browser }) => {
  const page = await enter(browser, 'dispatcher', '/#/events')
  await page.getByRole('button', { name: '历史', exact: true }).click()
  await expect(page.getByText('还没有归档的事件')).toBeVisible() // 两个页签的搜索框一样，等切过去再填
  await page.getByPlaceholder('标题 / 位置 / 编号').fill('查不到的')
  await expect(page.getByText('没有找到')).toBeVisible()
  await page.route('**/api/v1/events?*', (r) => r.abort())
  await page.getByPlaceholder('标题 / 位置 / 编号').fill('')
  await expect(page.getByText('连不上服务器，请检查网络后重试').first()).toBeVisible()
  await page.unroute('**/api/v1/events?*')
  await page.getByRole('button', { name: '重试' }).first().click()
  await expect(page.getByText('还没有归档的事件')).toBeVisible()
  await expect(page).toHaveURL(/#\/events\/history/)
  await page.reload()
  await expect(page).toHaveURL(/#\/events\/history/)
  await expect(page.getByText('还没有归档的事件')).toBeVisible()
  await page.context().close()
})

test('A13 20 个人同时用，一半查一半交，都成功，条数对得上', async ({ playwright, baseURL }) => {
  test.setTimeout(60_000)
  sql(`INSERT INTO users (username, real_name, password_hash, department_id, role_id, must_change_password)
    SELECT 'acc' || lpad(i::text, 2, '0'), '验收' || i, u.password_hash, u.department_id, u.role_id, false FROM users u, generate_series(1, 20) i WHERE u.username = 'dispatcher'
    ON CONFLICT DO NOTHING`)
  const people = await Promise.all(Array.from({ length: 20 }, async (_, i) => {
    const http = await playwright.request.newContext({ baseURL })
    const r = await (await http.post('/api/v1/auth/login', { data: { username: 'acc' + String(i + 1).padStart(2, '0'), password: DEV_PASSWORD } })).json()
    expect(r.code, r.message).toBe(0)
    return { http, i, token: r.data.csrfToken }
  }))
  const ROUNDS = 10
  const place = building()
  const took = []
  await Promise.all(people.map(async ({ http, i, token }) => {
    for (let n = 0; n < ROUNDS; n++) {
      const start = Date.now()
      const res = i % 2
        ? await http.get('/api/v1/events?scope=OPEN&pageSize=50')
        : await http.post('/api/v1/events', { headers: { 'X-CSRF-Token': token, 'Idempotency-Key': randomUUID() }, data: { title: `同时提交 ${i}-${n}`, category: 'DEVICE', level: 'NORMAL', buildingId: place } })
      took.push(Date.now() - start)
      expect((await res.json()).code).toBe(0)
    }
  }))
  expect(sql(`SELECT count(*) || ' ' || count(DISTINCT event_no) || ' ' || count(DISTINCT title) FROM events`)).toBe(`${10 * ROUNDS} ${10 * ROUNDS} ${10 * ROUNDS}`)
  const total = (await (await people[1].http.get('/api/v1/events/counts?scope=OPEN')).json()).data.total
  expect(total).toBe(10 * ROUNDS)
  took.sort((a, b) => a - b)
  console.log(`A13 共 ${took.length} 次，95% 在 ${took[Math.floor(took.length * 0.95)]} 毫秒内，最慢 ${took.at(-1)} 毫秒`)
  await Promise.all(people.map((p) => p.http.dispose()))
  sql(`UPDATE users SET status = 'DISABLED', deleted_at = now() WHERE username LIKE 'acc__'`) // 有操作日志，不能真删；留着会把用户列表挤到第二页
})

test('A14 供配电只能看：页面没有分合闸，接口清单里没有，发指令也被拒', async ({ browser }) => {
  const page = await enter(browser, ADMIN.username, '/#/power')
  await expect(page.locator('.page')).toBeVisible()
  await checkPage(page)
  await expect(page.getByRole('button', { name: /分闸|合闸|分合|遥控|定值/ })).toHaveCount(0)

  // 后端每个会改数据的地址
  const files = readdirSync('server/src/main/java', { recursive: true }).filter((f) => f.endsWith('Controller.java'))
  const writes = files.flatMap((f) => {
    const code = readFileSync('server/src/main/java/' + f, 'utf8')
    const base = /@RequestMapping\("([^"]*)"\)/.exec(code)?.[1] || ''
    return [...code.matchAll(/@(Post|Put|Delete|Patch)Mapping(?:\("([^"]*)"\))?/g)].map((m) => base + (m[2] || ''))
  })
  expect(writes.length).toBeGreaterThan(50)
  expect(writes.filter((p) => /\/power/.test(p)).sort()).toEqual(['/api/v1/power/storage-plans', '/api/v1/power/storage-plans/{id}/cancel', '/api/v1/power/storage-plans/{id}/confirm'])
  expect(writes.filter((p) => /switch|breaker|trip|protect/i.test(p))).toEqual([])

  const ids = sql(`SELECT d.id FROM devices d JOIN subsystems s ON s.id = d.subsystem_id WHERE s.code = 'POWER' AND d.deleted_at IS NULL`).split('\n')
  expect(ids.length).toBeGreaterThan(5)
  for (const id of ids) {
    for (const command of ['POWER_ON', 'POWER_OFF']) {
      const r = await call(page, 'POST', `/devices/${id}/commands`, { command, params: {}, reason: '验收试一下' })
      expect(r.message).toBe('供配电设备只能看，不能远程操作')
    }
  }
  expect(sql(`SELECT count(*) FROM device_commands c JOIN devices d ON d.id = c.device_id JOIN subsystems s ON s.id = d.subsystem_id WHERE s.code = 'POWER'`)).toBe('0')
  await page.context().close()
})
