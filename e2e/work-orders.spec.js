// P12 工单和保养计划
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const idOf = (name) => sql(`SELECT id FROM users WHERE username = '${name}'`)

test.beforeEach(() => {
  sql(`TRUNCATE work_order_logs, work_orders, maintenance_plans, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE`)
})

/** 直接在库里放几张工单 */
function addOrders(n, more = {}) {
  const o = { title: '冷却塔巡检', type: 'INSPECTION', status: 'PENDING_ACCEPT', user: 'maintainer', ...more }
  const done = o.status === 'COMPLETED'
  sql(`INSERT INTO work_orders (order_no, type, title, content, status, device_name_snapshot, asset_no_snapshot, location_snapshot,
      assignee_id, assignee_name_snapshot, idempotency_key, created_at, completed_at)
    SELECT 'WO-E2E-${o.title}-' || i, '${o.type}', '${o.title} ' || i, '看风机和水位', '${o.status}', '冷却塔', 'E2E-CT-01', '综合办公楼 12F',
      u.id, u.real_name, 'e2e-${o.title}-' || i, now() - interval '40 minutes', ${done ? "now() - interval '10 minutes'" : 'NULL'}
    FROM generate_series(1, ${n}) i, users u WHERE u.username = '${o.user}'`)
}

async function enter(page, username, path = '/#/ops/orders') {
  await page.goto(path)
  await login(page, username, DEV_PASSWORD)
}

async function pickDevice(dialog) {
  await dialog.getByLabel(/^(位置|楼栋)/).selectOption({ label: '1号配电房' })
  await dialog.getByLabel(/^楼层/).selectOption({ label: '1F' })
  await dialog.getByLabel(/^设备/).selectOption({ index: 1 })
}

test('新建、改派、关闭，刷新后还在', async ({ page }) => {
  const errors = watch(page, [api(400)])
  await enter(page, 'dispatcher')
  await expect(page.getByText('还没有工单')).toBeVisible()
  await page.getByRole('button', { name: '新建工单' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '派单' }).click()
  await expect(dialog.getByText('请填工单名称')).toBeVisible()
  await dialog.getByLabel(/^名称/).fill('变压器红外测温')
  await dialog.getByLabel(/^类型/).selectOption({ label: '巡检' })
  await dialog.getByLabel(/^负责人/).selectOption(idOf('maintainer'))
  await pickDevice(dialog)
  await dialog.getByLabel(/^要做什么/).fill('测三相接头温度')
  await dialog.getByRole('button', { name: '派单' }).dblclick()
  await expect(dialog).toBeHidden()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.reload()
  await checkPage(page)

  await page.getByRole('button', { name: '变压器红外测温' }).click()
  await expect(page.getByText('测三相接头温度')).toBeVisible()
  await checkPage(page)
  await page.getByRole('button', { name: '改派' }).click()
  await page.getByLabel(/^新负责人/).selectOption(idOf('maintainer2'))
  await page.getByLabel(/^改派原因/).fill('张伟休假')
  await page.getByRole('button', { name: '改派', exact: true }).click()
  await expect(page.getByText(/改为李强/)).toBeVisible()

  await page.getByRole('button', { name: '关闭工单' }).click()
  await page.getByRole('button', { name: '关闭工单' }).click()
  await expect(page.getByText('请填关闭原因')).toBeVisible()
  await page.getByLabel(/^关闭原因/).fill('变压器已停运')
  await page.getByRole('button', { name: '关闭工单' }).click()
  await expect(page.getByText('变压器已停运')).toBeVisible()
  await page.reload()
  await expect(page.getByText('变压器已停运')).toBeVisible()
  await page.getByRole('dialog').locator('.btn', { hasText: '关闭' }).last().click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.locator('tbody .tag')).toHaveText('已关闭')
  expect(errors).toEqual([])
})

test('筛选、翻页、统计、人员、导出对得上', async ({ page }) => {
  const errors = watch(page)
  addOrders(12)
  addOrders(2, { title: '滤网更换', type: 'PREDICTIVE', status: 'COMPLETED', user: 'maintainer2' })
  await enter(page, 'dispatcher')
  await expect(page.getByRole('button', { name: '全部 14' })).toBeVisible()
  await expect(page.locator('tbody tr')).toHaveCount(10)
  await expect(page.getByText('平均用时 30.0 分钟')).toBeVisible()
  await expect(page.getByRole('button', { name: /张伟/ })).toContainText('手上 12 单')
  await expect(page.getByRole('button', { name: /李强/ })).toContainText('今日完成 2 单')
  await page.getByRole('button', { name: '已完成 2' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.getByRole('button', { name: '全部 14' }).click()
  await page.getByRole('button', { name: /李强/ }).click()
  await expect(page.getByRole('button', { name: '全部 2' })).toBeVisible()
  await page.getByRole('button', { name: /李强/ }).click()
  await page.getByLabel('类型').selectOption('INSPECTION')
  await page.getByRole('button', { name: '今日', exact: true }).click()
  await page.getByPlaceholder('工单号 / 名称 / 设备 / 负责人').fill('没有这个')
  await expect(page.getByText('没有找到')).toBeVisible()
  await page.getByPlaceholder('工单号 / 名称 / 设备 / 负责人').fill('冷却塔')
  await expect(page.locator('tbody tr')).toHaveCount(10)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出' }).click()])
  expect(file.suggestedFilename()).toContain('工单')
  await checkPage(page)
  expect(errors).toEqual([])
})

test('保养计划：新增、到期派单、修改、删除', async ({ page }) => {
  const errors = watch(page, [api(400)])
  await enter(page, 'dispatcher', '/#/ops/plans')
  await page.getByRole('button', { name: '新增计划' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog.getByText('请填计划名称')).toBeVisible()
  await dialog.getByLabel(/^计划名称/).fill('配电柜季度保养')
  await pickDevice(dialog)
  await dialog.getByLabel(/^负责人/).selectOption(idOf('maintainer'))
  await dialog.getByLabel(/^保养内容/).fill('清灰，紧固接线端子')
  const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
  await dialog.getByLabel(/^下次日期/).fill(today)
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toBeHidden()
  const next = new Date(Date.now() + 8 * 3600e3 + 90 * 86400e3).toISOString().slice(0, 10)
  await expect(page.locator('tbody tr')).toContainText(next)
  await checkPage(page)

  await page.getByRole('button', { name: '修改' }).click()
  await dialog.getByLabel(/^周期/).fill('30')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.locator('tbody tr')).toContainText('30 天')
  await page.goto('/#/ops/orders')
  await expect(page.locator('tbody tr')).toContainText('计划保养')
  await page.goto('/#/ops/plans')
  await page.getByRole('button', { name: '删除' }).click()
  await dialog.getByRole('button', { name: '删除' }).click()
  await expect(page.getByText('还没有保养计划')).toBeVisible()
  expect(errors).toEqual([])
})

test('别人先接了单，改派会提示并取最新的', async ({ page }) => {
  const errors = watch(page, [api(409)])
  addOrders(1)
  await enter(page, 'dispatcher')
  await page.getByRole('button', { name: '冷却塔巡检 1' }).click()
  await page.getByRole('button', { name: '改派' }).click()
  sql(`UPDATE work_orders SET status = 'PROCESSING', accepted_at = now(), version = version + 1`)
  await page.getByLabel(/^新负责人/).selectOption(idOf('maintainer2'))
  await page.getByLabel(/^改派原因/).fill('换人')
  await page.getByRole('button', { name: '改派', exact: true }).click()
  await expect(page.getByRole('dialog').getByText('处理中')).toBeVisible()
  await expect(page.getByRole('button', { name: '改派' })).toBeHidden()
  expect(errors).toEqual([])
})

test('只能看的人没有新建、改派、关闭；接口失败能重试', async ({ page }) => {
  const errors = watch(page, [api(500)])
  addOrders(1)
  await page.route('**/api/v1/work-orders?*', (r) => r.fulfill({ status: 500, json: { code: 50000, message: '系统出错了' } }), { times: 1 })
  await enter(page, 'leader')
  await expect(page.getByText('系统出错了')).toBeVisible()
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '新建工单' })).toHaveCount(0)
  await page.getByRole('button', { name: '冷却塔巡检 1' }).click()
  await expect(page.getByText('看风机和水位')).toBeVisible()
  await expect(page.getByRole('button', { name: '改派' })).toHaveCount(0)
  await page.goto('/#/ops/plans')
  await expect(page.getByText('还没有保养计划')).toBeVisible()
  await expect(page.getByRole('button', { name: '新增计划' })).toHaveCount(0)
  expect(errors).toEqual([])
})
