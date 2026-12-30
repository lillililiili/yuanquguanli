// P06 事件待处理：研判、通知、派单、复核退回、归档、误报
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

let seq = 0
/** 直接在库里放一个待研判事件，返回标题 */
function addEvent(title, more = {}) {
  const e = { category: 'ENVIRONMENT', level: 'URGENT', minutes: 5, ...more }
  const no = `EV-E2E-${String(++seq).padStart(3, '0')}`
  sql(`INSERT INTO events (event_no, title, category, level, source, dedup_key, occurred_at, building_name_snapshot, floor_name_snapshot,
      room_name_snapshot, trigger_value_snapshot, threshold_snapshot, unit_snapshot)
    VALUES ('${no}', '${title}', '${e.category}', '${e.level}', 'SUBSYSTEM', '${no}', now() - interval '${e.minutes} minutes', '1号配电房', '1F', '变压器室', 38.6, 35, '℃');
    INSERT INTO event_timelines (event_id, to_status, action, operator_name_snapshot, happened_at)
      SELECT id, status, '发现', '系统', occurred_at FROM events WHERE event_no = '${no}'`)
  return title
}

test.beforeEach(() => {
  sql(`TRUNCATE work_order_logs, work_orders, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE`)
})

/** 用接口替现场的人走一步 */
async function field(page, orderNo, action, body = {}) {
  const me = await (await page.request.get('/api/v1/auth/me')).json()
  const id = sql(`SELECT id FROM work_orders WHERE order_no = '${orderNo}'`)
  const order = (await (await page.request.get('/api/v1/work-orders/' + id)).json()).data
  const res = await page.request.post(`/api/v1/work-orders/${id}/${action}`, {
    data: { version: order.version, ...body },
    headers: { 'X-CSRF-Token': me.data.csrfToken, 'Idempotency-Key': crypto.randomUUID() },
  })
  expect((await res.json()).code).toBe(0)
}

async function enter(page, username, path = '/#/events') {
  await page.goto(path)
  await login(page, username, DEV_PASSWORD)
}

test('从研判走到归档，中间退回一次，现场的人那边同步', async ({ page, browser }) => {
  test.setTimeout(60_000)
  const errors = watch(page, [api(400)])
  addEvent('变压器室温度过高')
  await enter(page, 'dispatcher')
  await expect(page.getByRole('heading', { name: '变压器室温度过高' })).toBeVisible()
  await checkPage(page)

  await page.getByRole('button', { name: '保存研判' }).click()
  await expect(page.getByText('请选风险等级')).toBeVisible()
  await page.getByRole('radio', { name: '高' }).check()
  await page.getByLabel(/^结论/).fill('排风机 F-02 停转')
  await page.getByLabel('原因 1').fill('排风机电流为 0')
  await page.getByLabel('占比 1').fill('60')
  await page.getByLabel(/^处置建议/).fill('检查电机\n检查控制回路')
  await page.getByRole('button', { name: '保存研判' }).click()
  await expect(page.getByText('高风险', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('检查控制回路')).toBeVisible()

  await page.getByRole('checkbox', { name: /张伟/ }).check()
  await page.getByRole('button', { name: '通知 1 人' }).click()
  await expect(page.getByRole('radio', { name: /赵敏/ })).toHaveCount(0) // 调度不能派给自己
  await page.getByRole('radio', { name: /张伟/ }).check()
  await page.getByLabel('处置要求').fill('15 分钟内到场')
  await page.getByRole('button', { name: '确认派单' }).dblclick()
  const orderNo = (await page.getByText(/^WO-\d{8}-\d+$/).textContent()).trim()
  expect(sql('SELECT count(*) FROM work_orders')).toBe('1')
  await checkPage(page)

  const worker = await (await browser.newContext()).newPage()
  await enter(worker, 'maintainer')
  await expect(worker.getByRole('heading', { name: '变压器室温度过高' })).toBeVisible()
  await expect(worker.getByRole('button', { name: '误报归档' })).toHaveCount(0)
  await field(worker, orderNo, 'accept')
  const head = page.locator('.ev-head')
  await expect(head).toContainText('前往现场') // 没刷新，靠推送
  await field(worker, orderNo, 'arrive')
  await field(worker, orderNo, 'submit', { result: '换了接触器' })
  await expect(page.getByText('换了接触器').first()).toBeVisible()

  await page.getByRole('button', { name: '退回重做' }).click()
  await expect(page.getByText('请填退回原因')).toBeVisible()
  await page.getByLabel(/^复核意见/).fill('温度没降下来')
  await page.getByRole('button', { name: '退回重做' }).click()
  await expect(head).toContainText('处置中')
  await expect(page.getByText('第 1 次退回')).toBeVisible()
  await field(worker, orderNo, 'submit', { result: '又换了电机' })
  await page.getByRole('button', { name: '复核通过' }).click()
  await page.getByRole('button', { name: '归档，之后不能再改' }).click()
  await expect(head).toContainText('已归档')
  await expect(page.getByText('没有待处理的事件')).toBeVisible()
  await checkPage(page)
  await worker.context().close()
  expect(errors).toEqual([])
})

test('误报要填原因，填了直接归档', async ({ page }) => {
  const errors = watch(page, [api(400)])
  addEvent('烟感报警', { category: 'FIRE' })
  await enter(page, 'dispatcher')
  await page.getByRole('button', { name: '误报归档' }).click()
  const box = page.getByRole('dialog', { name: '误报归档' })
  await box.getByRole('button', { name: '按误报归档' }).click()
  await expect(box.getByText('请填误报原因')).toBeVisible()
  await box.getByLabel(/^误报原因/).fill('厨房油烟')
  await box.getByRole('button', { name: '按误报归档' }).click()
  await expect(box).toBeHidden()
  await expect(page.getByText('厨房油烟').first()).toBeVisible()
  expect(sql('SELECT status || close_type FROM events')).toBe('ARCHIVEDFALSE_ALARM')
  expect(errors).toEqual([])
})

test('筛选、翻页、刷新不丢，新事件自动出现，断网能重试', async ({ page }) => {
  const errors = watch(page, [/ERR_FAILED/])
  for (let i = 1; i <= 12; i++) addEvent('照明异常' + i, { category: 'DEVICE', level: 'NORMAL', minutes: i })
  addEvent('负荷突增', { category: 'ENERGY', level: 'IMPORTANT', minutes: 30 })
  sql(`UPDATE events SET status = 'PENDING_NOTIFY' WHERE title = '负荷突增'`)
  await enter(page, 'dispatcher')
  await expect(page.getByText('共 13 条')).toBeVisible()
  await expect(page.getByLabel('各环节事件数')).toContainText('待研判 12')
  await page.getByRole('button', { name: '设备', exact: true }).click()
  await expect(page.getByText('共 12 条')).toBeVisible()
  await page.getByLabel('下一页').click()
  await page.getByRole('button', { name: /照明异常12/ }).click()
  await expect(page.getByRole('heading', { name: '照明异常12' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '照明异常12' })).toBeVisible()
  await expect(page.getByRole('button', { name: /照明异常11/ })).toBeVisible()
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await page.getByRole('button', { name: /^待通知/ }).click()
  await expect(page.getByText('共 1 条')).toBeVisible()
  await page.getByRole('button', { name: /^待通知/ }).click()
  await page.getByPlaceholder('标题 / 位置 / 编号').fill('没有的')
  await expect(page.getByText('没有找到')).toBeVisible()
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)

  await page.route('**/api/v1/events?*', (r) => r.abort())
  await page.getByPlaceholder('标题 / 位置 / 编号').fill('负荷')
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/events?*')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByRole('button', { name: /负荷突增/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('别人先改了会提示，填的不丢，点了才换成最新的；领导只能看；没权限的打不开', async ({ page, browser }) => {
  const errors = watch(page, [api(409)])
  addEvent('门禁离线', { category: 'ACCESS' })
  await enter(page, 'dispatcher')
  await page.getByRole('radio', { name: '低' }).check()
  await page.getByLabel(/^结论/).fill('看一下')
  // 填到一半来了新事件，不换掉正在填的
  addEvent('刚来的新事件', { minutes: 0 })
  await page.getByRole('button', { name: '通行', exact: true }).click()
  await page.getByRole('button', { name: '全部', exact: true }).click()
  await expect(page.getByRole('button', { name: /刚来的新事件/ })).toBeVisible()
  await expect(page.getByLabel(/^结论/)).toHaveValue('看一下')
  sql(`UPDATE events SET version = version + 1, status = 'PENDING_NOTIFY' WHERE title = '门禁离线'`)
  await page.getByRole('button', { name: '保存研判' }).click()
  await expect(page.getByText('别人刚改过，请刷新')).toBeVisible()
  await expect(page.getByLabel(/^结论/)).toHaveValue('看一下') // 填的还在，点了才换
  await page.getByRole('button', { name: '看最新的' }).click()
  await expect(page.locator('.ev-head')).toContainText('待通知')
  expect(errors).toEqual([])

  const leader = await (await browser.newContext()).newPage()
  await enter(leader, 'leader')
  await leader.getByRole('button', { name: /门禁离线/ }).click()
  await expect(leader.getByRole('heading', { name: '门禁离线' })).toBeVisible()
  await expect(leader.getByText('等值班调度处理')).toBeVisible()
  await expect(leader.getByRole('button', { name: '误报归档' })).toHaveCount(0)
  await leader.context().close()

  const viewer = await (await browser.newContext()).newPage()
  await enter(viewer, 'viewer')
  await expect(viewer.getByText('没有权限看这一页')).toBeVisible()
  await expect(viewer.getByRole('link', { name: '事件中心' })).toHaveCount(0)
  expect((await viewer.request.get('/api/v1/events')).status()).toBe(403)
  await viewer.context().close()
})

test('登记事件：选到设备，连点两下只有一条，刷新还在', async ({ page }) => {
  const errors = watch(page, [api(400)])
  await enter(page, 'dispatcher')
  await expect(page.getByText('没有待处理的事件')).toBeVisible()
  await page.getByRole('button', { name: '登记事件' }).click()
  const box = page.getByRole('dialog', { name: '登记事件' })
  await box.getByRole('button', { name: '登记', exact: true }).click()
  await expect(box.getByText('请填事件名称')).toBeVisible()
  await box.getByLabel(/^事件名称/).fill('变压器异响')
  await box.getByLabel(/^类别/).selectOption('设备')
  await box.getByLabel(/^等级/).selectOption('重要')
  await box.getByLabel(/^位置/).selectOption('1号配电房')
  await box.getByLabel('楼层').selectOption('1F')
  await box.getByLabel('房间').selectOption('TR 变压器室')
  await box.getByLabel(/^设备/).selectOption('2#干式变压器（P1-TRANSFORMER-002）')
  await box.getByRole('button', { name: '登记', exact: true }).dblclick()
  await expect(box).toBeHidden()
  await page.reload()
  await expect(page.locator('.ev-head')).toContainText('2#干式变压器（P1-TRANSFORMER-002）')
  await expect(page.getByText('未接入')).toBeVisible()
  await checkPage(page)
  expect(sql('SELECT count(*) FROM events')).toBe('1')
  await page.getByRole('link', { name: '看现场' }).click()
  await expect(page).toHaveURL(/#\/twin\/\d+\/\d+\/\d+$/)
  await expect(page.locator('.tw-page')).toContainText('2#干式变压器')
  await expect(page.locator('.tw-page')).toContainText('变压器异响')
  await page.goBack()
  await expect(page.locator('.ev-head')).toContainText('变压器异响')
  expect(errors).toEqual([])
})

test('生成研判草稿：填进表单能改能退回，保存才算数；模型出错能手填', async ({ page }) => {
  let reply = '{"riskLevel":"HIGH","summary":"排风机停转","causes":["电机过热","接触器损坏"],"suggestions":["检查电机","更换接触器"]}'
  const model = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }))
  })
  await new Promise((ok) => model.listen(0, '127.0.0.1', ok))
  const forget = () => sql('DELETE FROM ai_call_logs; DELETE FROM ai_model_evaluations; DELETE FROM ai_models')
  try {
    forget()
    const errors = watch(page, [api(502), api(503)])
    addEvent('变压器室温度过高')
    await enter(page, 'dispatcher')
    await expect(page.getByLabel(/^结论/)).toBeVisible()
    await expect(page.getByRole('button', { name: '生成草稿' })).toHaveCount(0) // 没配置模型
    sql(`INSERT INTO ai_models (name, kind, base_url, model_code, version, needs_key, status)
      VALUES ('测试模型', 'CHAT', 'http://127.0.0.1:${model.address().port}/v1', 'qwen', '1', false, 'ENABLED')`)
    await page.reload()
    await page.getByLabel(/^结论/).fill('我先写的')
    await page.getByRole('button', { name: '生成草稿' }).click()
    await expect(page.getByLabel(/^结论/)).toHaveValue('排风机停转')
    await expect(page.getByRole('radio', { name: '高' })).toBeChecked()
    await expect(page.getByLabel('原因 2')).toHaveValue('接触器损坏')
    await expect(page.getByLabel(/^处置建议/)).toHaveValue('检查电机\n更换接触器')
    expect(sql('SELECT count(*) FROM event_analyses')).toBe('0')
    await checkPage(page)

    await page.getByRole('button', { name: '不用草稿' }).click()
    await expect(page.getByLabel(/^结论/)).toHaveValue('我先写的')
    reply = '说不清楚'
    await page.getByRole('button', { name: '生成草稿' }).click()
    await expect(page.getByRole('alert')).toContainText('模型没给出研判')
    await expect(page.getByLabel(/^结论/)).toHaveValue('我先写的')

    reply = '{"riskLevel":"LOW","summary":"温度偏高","causes":["通风差"],"suggestions":["开风机"]}'
    await page.getByRole('button', { name: '生成草稿' }).click()
    await expect(page.getByLabel(/^结论/)).toHaveValue('温度偏高')
    await page.getByLabel(/^结论/).fill('温度偏高，风机没开')
    await page.getByRole('button', { name: '保存研判' }).click()
    await expect(page.locator('.ev-conclusion')).toHaveText('温度偏高，风机没开')
    await page.reload()
    await expect(page.getByText(/模型研判 · 测试模型/)).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    model.close()
    forget()
  }
})

test('识别抓拍图：显示框，点开看大图；没有图不显示', async ({ page, browser }) => {
  const errors = watch(page)
  await enter(page, 'dispatcher')
  await expect(page.getByRole('navigation').first()).toBeVisible()
  // 传一张真图，再当成算法服务报来的
  const me = await (await page.request.get('/api/v1/auth/me')).json()
  const image = await page.screenshot({ type: 'jpeg' })
  const up = await page.request.post('/api/v1/files', {
    multipart: { bizType: 'camera_snapshot', file: { name: 'a.jpg', mimeType: 'image/jpeg', buffer: image } },
    headers: { 'X-CSRF-Token': me.data.csrfToken },
  })
  const file = (await up.json()).data.id
  addEvent('储能站攀爬翻越', { category: 'SECURITY' })
  addEvent('没有抓拍图的事件')
  sql(`UPDATE files SET biz_id = (SELECT id FROM cameras WHERE channel_no = 'E1-CAM') WHERE id = ${file};
    DELETE FROM recognition_records WHERE source_record_no = 'E2E-SHOT';
    INSERT INTO recognition_records (source_record_no, camera_id, algorithm_id, camera_name_snapshot, result_code, confidence, box, snapshot_file_id, captured_at, received_at)
      SELECT 'E2E-SHOT', c.id, a.id, '储能站摄像机', 'CLIMBING', 0.95, '[0.2,0.3,0.25,0.4]', ${file}, now(), now() FROM cameras c, ai_algorithms a WHERE c.channel_no = 'E1-CAM' AND a.code = 'PERIMETER';
    INSERT INTO alarm_signals (source, source_signal_no, content, occurred_at, received_at, event_id)
      SELECT 'M08', 'E2E-SHOT', '攀爬翻越', now(), now(), id FROM events WHERE title = '储能站攀爬翻越';
    UPDATE events SET assignee_id = (SELECT id FROM users WHERE username = 'maintainer') WHERE title = '储能站攀爬翻越'`)
  const id = (title) => sql(`SELECT id FROM events WHERE title = '${title}'`)
  const look = async (p) => {
    await expect(p.getByText('识别抓拍', { exact: true })).toBeVisible()
    await expect.poll(() => p.locator('.ev-shots img').evaluate((x) => x.naturalWidth)).toBeGreaterThan(0)
  }
  await page.goto('/#/events/pending/' + id('储能站攀爬翻越'))
  await look(page)
  await checkPage(page)
  await page.getByTitle('看大图').click()
  const big = page.getByRole('dialog', { name: /储能站摄像机/ })
  await expect(big.locator('i')).toHaveCSS('position', 'absolute')
  await checkPage(page)
  await big.getByRole('button', { name: '关闭', exact: true }).click()
  await page.goto('/#/events/pending/' + id('没有抓拍图的事件'))
  await expect(page.getByRole('heading', { name: '没有抓拍图的事件' })).toBeVisible()
  await expect(page.getByText('识别抓拍', { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])

  // 运维不能看智慧安防，派给自己的事件照样看得到图
  const other = await (await browser.newContext()).newPage()
  await enter(other, 'maintainer', '/#/events/pending/' + id('储能站攀爬翻越'))
  await look(other)
})

for (const [name, cut, back] of [
  ['断网', (c) => c.setOffline(true), (c) => c.setOffline(false)],
  ['服务器出错', (c) => c.route('**/api/v1/events/*', (r) => r.fulfill({ status: 500, json: { code: 50001, message: '系统出错，请重试' } })), (c) => c.unroute('**/api/v1/events/*')],
  ['登录过期', (c) => c.clearCookies(), async (c, page) => {
    await expect(page.locator('#login-error')).toHaveText('登录已过期，请重新登录')
    await login(page, 'dispatcher', DEV_PASSWORD)
    await expect(page.getByLabel('账号', { exact: true })).toBeHidden()
  }],
]) {
  test(`研判填到一半${name}一分多钟，恢复后填的还在`, async ({ page, context }) => {
    addEvent('变压器室温度过高')
    await page.clock.install()
    await enter(page, 'dispatcher')
    await page.getByLabel(/^结论/).fill('填了一半')
    await cut(context)
    await page.clock.runFor(65_000)
    await page.waitForTimeout(1000) // 等那次失败回来
    await back(context, page)
    await page.clock.runFor(20_000)
    await page.waitForTimeout(1000)
    await expect(page.getByLabel(/^结论/)).toHaveValue('填了一半')
    await page.getByRole('radio', { name: '低' }).check()
    await page.getByRole('button', { name: '保存研判' }).click()
    await expect(page.locator('.ev-head')).toContainText('待通知')
  })
}
