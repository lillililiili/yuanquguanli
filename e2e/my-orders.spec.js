// P14 我的工单：接单、到场、拍照、提交，断网后补传
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const NET = [/ERR_INTERNET_DISCONNECTED|ERR_FAILED|WebSocket|\[vite\]/]
const PNG = { name: '现场.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }

test.use({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

test.beforeEach(() => {
  sql(`TRUNCATE work_order_logs, work_orders, maintenance_plans, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE;
    DELETE FROM files WHERE biz_type = 'work_order'`)
})

function addOrder(title, user = 'maintainer') {
  sql(`INSERT INTO work_orders (order_no, type, title, content, location_snapshot, device_name_snapshot, asset_no_snapshot, assignee_id, assignee_name_snapshot, idempotency_key)
    SELECT 'WO-E2E-${title}', 'INSPECTION', '${title}', '看皮带和轴承，听有没有异响', '综合办公楼 12F', '冷却塔', 'E2E-CT-01', id, real_name, 'e2e-${title}' FROM users WHERE username = '${user}'`)
}
const state = () => sql(`SELECT string_agg(l.action, ',' ORDER BY l.id) FROM work_order_logs l`)

async function enter(page, username = 'maintainer') {
  await page.goto('/')
  await login(page, username, DEV_PASSWORD)
}

test('接单、到场、拍照提交，刷新后还在', async ({ page }) => {
  const errors = watch(page)
  addOrder('冷却塔巡检')
  addOrder('别人的工单', 'maintainer2')
  await enter(page)
  await expect(page.locator('.mo-item')).toHaveCount(1)
  await checkPage(page)
  await page.getByRole('button', { name: /冷却塔巡检/ }).click()
  await page.getByRole('button', { name: '接单', exact: true }).dblclick()
  await page.getByRole('button', { name: '我已到场' }).click()
  await page.getByRole('button', { name: '提交结果' }).click()
  await expect(page.getByText('请填处置结果')).toBeVisible()
  await page.getByLabel(/^处置结果/).fill('皮带松了，已张紧，运行正常')
  await page.getByLabel('从相册选').setInputFiles([PNG, PNG])
  await page.getByRole('button', { name: '去掉照片 2' }).click()
  await page.getByLabel('拍照').setInputFiles(PNG)
  await page.getByRole('button', { name: '去掉照片 2' }).click()
  await expect(page.locator('.mo-photos img')).toHaveCount(1)
  await checkPage(page)
  await page.getByRole('button', { name: '提交结果' }).click()
  await expect(page.locator('.mo-detail .tag').first()).toHaveText('已完成')
  await page.reload()
  await expect(page.getByText('皮带松了，已张紧，运行正常')).toBeVisible()
  await expect(page.locator('.ev-photos img')).toHaveCount(1)
  await checkPage(page)
  expect(state()).toBe('接单,到场,提交结果')
  await page.getByRole('button', { name: '全部工单' }).click()
  await expect(page.getByText('没有要处理的工单')).toBeVisible()
  await page.getByRole('button', { name: '已结束' }).click()
  await expect(page.locator('.mo-item')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('断网时三步都能做，照片也在，连上后自动传，时间按现场的记', async ({ page, context }) => {
  test.setTimeout(60_000)
  const errors = watch(page, NET)
  addOrder('水泵房巡检')
  await enter(page)
  await page.getByRole('button', { name: /水泵房巡检/ }).click()
  await expect(page.getByRole('button', { name: '接单', exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: '接单', exact: true }).click()
  await page.getByRole('button', { name: '我已到场' }).click()
  await page.getByLabel(/^处置结果/).fill('阀门漏水，换了垫片')
  await page.getByLabel('从相册选').setInputFiles(PNG)
  await page.getByRole('button', { name: '提交结果' }).click()
  await expect(page.getByText('接单、到场、处置结果已存在手机里，连上网会自动上传')).toBeVisible()
  await checkPage(page)
  expect(state()).toBe('')
  const left = Date.now()
  await page.waitForTimeout(1500)
  await context.setOffline(false)
  await expect(page.locator('.mo-detail .tag').first()).toHaveText('已完成', { timeout: 20_000 })
  await expect(page.getByText(/已存在手机里/)).toBeHidden()
  expect(state()).toBe('接单,到场,提交结果')
  expect(+sql(`SELECT count(*) FROM files WHERE biz_type = 'work_order' AND biz_id IS NOT NULL`)).toBe(1)
  expect(+sql(`SELECT extract(epoch FROM accepted_at) * 1000 FROM work_orders`)).toBeLessThan(left)
  expect(errors).toEqual([])
})

test('后端收到了但手机没等到回复，再传也只记一次', async ({ page }) => {
  const errors = watch(page, NET)
  addOrder('电梯巡检')
  await enter(page)
  await page.getByRole('button', { name: /电梯巡检/ }).click()
  await page.route('**/accept', async (r) => {
    await r.fetch()
    await r.abort()
  }, { times: 1 })
  await page.getByRole('button', { name: '接单', exact: true }).click()
  await expect(page.getByText(/接单已存在手机里/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '我已到场' })).toBeVisible()
  await expect(page.getByText(/已存在手机里/)).toBeHidden()
  expect(state()).toBe('接单')
  expect(errors).toEqual([])
})

test('断网时工单被改派，连上后说明原因，可以不传', async ({ page, context }) => {
  const errors = watch(page, [...NET, api(404)])
  addOrder('风机巡检')
  await enter(page)
  await page.getByRole('button', { name: /风机巡检/ }).click()
  await expect(page.getByRole('button', { name: '接单', exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: '接单', exact: true }).click()
  await expect(page.getByText(/接单已存在手机里/)).toBeVisible()
  sql(`UPDATE work_orders SET version = version + 1, assignee_id = (SELECT id FROM users WHERE username = 'maintainer2')`)
  await context.setOffline(false)
  await expect(page.getByText('接单没传上去')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: '不传了' }).click()
  await expect(page.getByText('接单没传上去')).toBeHidden()
  await expect(page.getByText('这张工单不归你处理了')).toBeVisible()
  await page.getByRole('button', { name: '全部工单' }).click()
  await expect(page.getByText('没有要处理的工单')).toBeVisible()
  expect(state()).toBe('')
  expect(errors).toEqual([])
})

test('手机上改密码的窗口不出屏', async ({ page }) => {
  await enter(page)
  await page.getByRole('button', { name: '用户菜单' }).click()
  await page.getByRole('button', { name: '修改密码' }).click()
  const box = await page.getByRole('dialog', { name: '修改密码' }).boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(8)
  expect(box.x + box.width).toBeLessThanOrEqual(390 - 8)
})
