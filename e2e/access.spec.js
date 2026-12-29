// P11 通行管理：预约、审批、补登记、记录查询和导出、权限、断网重试
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'
import { dayPassages } from '../tools/device-simulator/model.mjs'

const open = async (page, user, path = '') => {
  await page.goto('/#/access' + path)
  await login(page, user, DEV_PASSWORD)
}
const dialog = (page, name) => page.getByRole('dialog', { name })
// 预约从零点到 23:59，任何时候跑都有效
const book = async (page, name, phone, plate) => {
  await page.getByRole('button', { name: '新增预约' }).click()
  const box = dialog(page, '新增访客预约')
  await box.getByLabel(/^访客姓名/).fill(name)
  await box.getByLabel(/^手机号/).fill(phone)
  await box.getByLabel('单位').fill('电力试验中心')
  await box.getByLabel('车牌').fill(plate)
  await box.getByLabel(/^到访时间/).fill('00:00')
  await box.getByLabel(/^离开时间/).fill('23:59')
  return box
}

test('预约、审批、补登记走完一趟，刷新还在', async ({ page, browser }) => {
  const errors = watch(page, [api(400)])
  await open(page, 'approver')
  const box = await book(page, '吴昊', '13900000001', '鲁A12345')
  await box.getByRole('button', { name: '提交' }).click()
  await expect(box.getByRole('alert')).toHaveText('请输入来访事由')
  await box.getByLabel(/^来访事由/).fill('设备技术交流')
  await box.getByRole('button', { name: '提交' }).dblclick()
  await expect(box).toBeHidden()
  await page.reload()
  await expect(page.getByText('今日全部 1')).toBeVisible()
  await expect(page.getByText('在园人数')).toHaveCount(0) // 审批员看不到全园区的数
  await checkPage(page)

  await page.getByRole('button', { name: '通过' }).click()
  await dialog(page, '通过预约').getByRole('button', { name: '通过' }).click()
  const qr = dialog(page, '访客通行码')
  await expect(qr.getByAltText('吴昊的通行码')).toBeVisible()
  await expect(qr.getByText('车位 B-001')).toBeVisible()
  await qr.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.getByText('已审批 1')).toBeVisible()

  const guard = await (await browser.newContext()).newPage()
  const guardErrors = watch(guard)
  await open(guard, 'guard')
  for (const [kind, gate, status] of [['人员入园', '主入口人行闸机', '已到访'], ['人员离园', '北门人行闸机', '已离园']]) {
    await guard.getByRole('button', { name: '详情' }).click()
    const detail = dialog(guard, '访客通行详情')
    await detail.getByRole('button', { name: '补登记' }).click()
    const form = dialog(guard, '补登记通行')
    await form.getByLabel(/^补什么/).selectOption({ label: kind })
    await form.getByLabel(/^出入口/).selectOption({ label: gate })
    await form.getByLabel(/^漏记原因/).fill('闸机没识别到')
    if (kind === '人员离园') sql(`UPDATE visitor_bookings SET arrived_at = arrived_at - interval '5 minutes'`)
    await form.getByRole('button', { name: '保存' }).click()
    await expect(detail.getByText(gate)).toBeVisible()
    await expect(detail.locator('.tag')).toHaveText(status)
    await checkPage(guard)
    await detail.getByRole('button', { name: '关闭', exact: true }).click()
  }
  await expect(page.getByText('已离园 1')).toBeVisible({ timeout: 8000 }) // 另一个人的页面自己更新
  expect(errors).toEqual([])
  expect(guardErrors).toEqual([])
})

test('通行记录：统计、列表、导出一致，刷新不丢条件', async ({ page }) => {
  const errors = watch(page)
  sql(`INSERT INTO access_records (source, source_record_no, gate_id, gate_name_snapshot, direction, subject_type, person_id,
      name_snapshot, department_snapshot, method, result, passed_at, received_at)
    SELECT 'E2E', p.id, g.id, g.name, 'IN', 'PERSON', p.id, p.name, p.department, 'FACE', 'PASSED',
      date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai', now()
    FROM people p, gates g WHERE g.code = 'P-MAIN' ORDER BY p.id LIMIT 25;
    INSERT INTO access_hourly (gate_id, hour_start, subject_type, in_count, out_count, denied_count)
    SELECT gate_id, passed_at, subject_type, 25, 0, 0 FROM access_records WHERE source = 'E2E' LIMIT 1
    ON CONFLICT (gate_id, hour_start, subject_type) DO UPDATE SET in_count = access_hourly.in_count + 25`)
  await open(page, 'dispatcher')
  const count = page.getByRole('button', { name: /今日入园人次/ })
  await expect(count).toContainText('26') // 25 条加上一个用例补登记的 1 条
  await expect(page.getByRole('button', { name: /剩余车位/ })).toContainText('—') // 停车没接通，不显示成 0
  await checkPage(page)
  await count.click()
  const box = dialog(page, '出入口通行记录')
  await expect(box.getByText('共 26 条')).toBeVisible()
  await box.getByLabel('下一页').click()
  await expect(box.locator('tbody tr')).toHaveCount(6)
  await page.reload()
  await expect(box.locator('tbody tr')).toHaveCount(6)
  await expect(box.getByLabel('方向')).toHaveValue('IN')
  const [file] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: '导出' }).click()])
  expect(file.suggestedFilename()).toContain('通行记录')
  expect(readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK')
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)
  await box.locator('tbody tr').first().click()
  await dialog(page, '通行记录').last().getByRole('button', { name: '关闭', exact: true }).click()
  await box.getByLabel('关闭窗口').click()
  await expect(page).toHaveURL(/#\/access$/)

  await page.getByLabel('姓名或车牌').fill('吴昊')
  await page.getByRole('button', { name: '检索' }).click()
  await expect(page.locator('.access-trail > div')).toHaveCount(2)
  await page.getByRole('button', { name: '台账' }).click()
  await expect(dialog(page, '访客台账').getByRole('row', { name: /吴昊/ })).toContainText('139****0001')
  await checkPage(page)
  expect(errors).toEqual([])
})

test('模拟器过闸：先进后出，车道不走反，重算一遍编号不变', () => {
  const start = Date.parse('2026-12-29T00:00:00+08:00')
  const people = Array.from({ length: 100 }, (_, i) => ({ person_no: '人' + i, plate_no: i < 50 ? '车' + i : null }))
  const names = { 入口: '车辆入口 1#道闸', 出口: '车辆出口 2#道闸', 东侧: '东侧车行道闸', 主入口: '主入口人行闸机' }
  const gates = Object.entries(names).map(([code, name]) => ({ code, name, type: name.includes('车') ? 'VEHICLE' : 'PERSON' }))
  const all = dayPassages(start, people, gates)
  expect(dayPassages(start, people, gates)).toEqual(all)
  expect(new Set(all.map((x) => x.recordNo)).size).toBe(all.length)

  const inside = new Set()
  const seen = {}
  for (const x of all.filter((x) => x.result === 'PASSED')) {
    const who = x.plateNo || x.personNo
    expect(inside.has(who)).toBe(x.direction === 'OUT')
    inside[x.direction === 'IN' ? 'add' : 'delete'](who)
    ;(seen[x.gateCode] ??= new Set()).add(x.direction)
  }
  expect(inside.size).toBe(0) // 晚上都走了
  expect([...seen.入口]).toEqual(['IN'])
  expect([...seen.出口]).toEqual(['OUT'])
  expect(seen.东侧.size).toBe(2)
  expect(seen.主入口.size).toBe(2)
})

test('没权限的人进不来，接口断开能重试', async ({ page }) => {
  watch(page)
  await open(page, 'maintainer')
  await expect(page.getByText('没有权限看这一页')).toBeVisible()
  expect((await page.request.get('/api/v1/visitor-bookings')).status()).toBe(403)
  await page.context().clearCookies()
  await page.route('**/api/v1/access/records?*', (r) => r.abort())
  await page.reload()
  await login(page, 'guard', DEV_PASSWORD)
  await expect(page.getByText('连不上服务器，请检查网络后重试').first()).toBeVisible()
  await page.unroute('**/api/v1/access/records?*')
  await page.getByRole('button', { name: '重试' }).last().click()
  await expect(page.locator('#root table').first().getByText('主入口人行闸机').first()).toBeVisible()
  await expect(page.getByRole('button', { name: '通过' })).toHaveCount(0)
})
