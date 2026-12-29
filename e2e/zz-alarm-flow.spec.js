// 整条线走一遍：设备读数超限 → 生成事件 → 研判、通知、派单 → 手机上处置 → 复核、归档。
// 会往库里写全园区的读数，文件名排在最后，不影响别的用例。
import { expect, test } from '@playwright/test'
import { startSimulator } from '../tools/device-simulator/index.mjs'
import { login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const ADDRESS = 'P1-TR2.oil_temp_c'

test('变压器超温，从告警走到归档', async ({ page, browser }) => {
  test.setTimeout(60_000)
  sql(`TRUNCATE work_order_logs, work_orders, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events, event_rules CASCADE;
    UPDATE device_states SET open_alarm_count = 0, open_repair_count = 0; -- 前面的用例直接清表，设备上的计数要一起清
    INSERT INTO event_rules (name, category, level, condition, duration_seconds)
    VALUES ('变压器温度过高', 'ENERGY', 'URGENT', '{"pointCode":"oil_temp_c","operator":"GT","threshold":90,"unit":"℃","deviceCategory":"TRANSFORMER"}', 0)`)
  const status = () => sql(`SELECT display_status FROM v_device_state WHERE point_code = 'P1-TR2'`)
  const errors = watch(page)
  const devices = await startSimulator({ prefix: 'park-e2e', database: 'park_e2e', port: null })
  try {
    await page.goto('/#/events')
    await login(page, 'dispatcher', DEV_PASSWORD)
    await expect(page.getByText('没有待处理的事件')).toBeVisible()

    await devices.set(ADDRESS, 96)
    await expect(page.getByRole('heading', { name: '变压器温度过高' })).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.ev-overview')).toContainText('96℃')
    await expect(page.locator('.ev-overview')).toContainText('90℃')
    await expect.poll(status).toBe('ALARM')
    await devices.set(ADDRESS, 97) // 还没恢复，不重复报
    await page.getByRole('radio', { name: '高' }).check()
    await page.getByLabel(/^结论/).fill('冷却风机停转')
    await page.getByRole('button', { name: '保存研判' }).click()
    await page.getByRole('checkbox', { name: /张伟/ }).check()
    await page.getByRole('button', { name: '通知 1 人' }).click()
    await page.getByRole('radio', { name: /张伟/ }).check()
    await page.getByRole('button', { name: '确认派单' }).click()
    await expect(page.locator('.ev-head .tag').first()).toHaveText('待接单')

    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
    const worker = await phone.newPage()
    const workerErrors = watch(worker)
    await worker.goto('/')
    await login(worker, 'maintainer', DEV_PASSWORD)
    await expect(worker.getByTitle('消息')).toHaveText('2') // 预警和新工单
    await worker.getByRole('button', { name: /变压器温度过高/ }).click()
    await worker.getByRole('button', { name: '接单', exact: true }).click()
    await expect.poll(status).toBe('REPAIRING')
    await worker.getByRole('button', { name: '我已到场' }).click()
    await worker.getByLabel(/^处置结果/).fill('换了风机接触器，温度降下来了')
    await devices.set(ADDRESS, 68)
    await worker.getByRole('button', { name: '提交结果' }).click()

    await expect(page.locator('.ev-head .tag').first()).toHaveText('待复核', { timeout: 15_000 })
    await expect(page.locator('.ev-records')).toContainText('恢复')
    await page.getByRole('button', { name: '复核通过' }).click()
    await page.getByRole('button', { name: '归档，之后不能再改' }).click()
    await expect(page.locator('.ev-head .tag').first()).toHaveText('已归档')
    await expect.poll(status).toBe('ONLINE')
    await page.goto('/#/events/history')
    await expect(page.locator('.ev-row')).toHaveCount(1)
    expect(sql('SELECT count(*) FROM events')).toBe('1')
    expect(sql('SELECT status FROM work_orders')).toBe('COMPLETED')
    expect(workerErrors).toEqual([])
    expect(errors).toEqual([])
    await phone.close()
  } finally {
    await devices.stop()
  }
})
