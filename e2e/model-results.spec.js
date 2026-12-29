// 算法服务报来的预测、削峰方案和设备诊断。模拟器扮演算法服务和空调，从报上来到设备回执走一圈
import { expect, test } from '@playwright/test'
import { startSimulator } from '../tools/device-simulator/index.mjs'
import { checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const clean = () => sql(`DELETE FROM load_forecasts; DELETE FROM leave_forecasts; DELETE FROM peak_strategies; DELETE FROM device_commands;
  DELETE FROM access_hourly; DELETE FROM load_limits WHERE valid_from > '2020-02-01';
  DELETE FROM energy_hourly; DELETE FROM energy_daily; DELETE FROM power_minutely; DELETE FROM power_quality_records; DELETE FROM load_alarms;
  TRUNCATE work_order_logs, work_orders, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE;
  UPDATE power_point_maps SET last_value = NULL, last_quality = NULL, last_collected_at = NULL;
  DELETE FROM point_latest; DELETE FROM point_readings; DELETE FROM device_states; UPDATE gateways SET online = false, last_seen_at = NULL;
  UPDATE devices SET health_score = NULL, health_note = NULL, health_scored_at = NULL WHERE health_score IS NOT NULL`)
test.beforeEach(clean)
test.afterAll(clean)

test('预测和方案报上来，采纳后设备执行成功，刷新还在', async ({ page }) => {
  const errors = watch(page)
  // 上限调低，预测一定会超；昨天每小时离园 40 人
  sql(`INSERT INTO load_limits (limit_kw, valid_from) VALUES (20, now() - interval '1 minute');
    INSERT INTO access_hourly (gate_id, hour_start, subject_type, in_count, out_count, denied_count)
    SELECT (SELECT min(id) FROM gates WHERE type <> 'VEHICLE'), date_trunc('hour', now()) - h * interval '1 hour', 'PERSON', 0, 40, 77 FROM generate_series(1, 24) h`)
  const sim = await startSimulator({ database: 'park_e2e', prefix: 'park-e2e', port: null })
  try {
    await sim.forecast()
    await sim.forecast() // 又报一次：预测是新的一批，方案还是那一个
    await expect.poll(() => sql('SELECT count(DISTINCT batch_no) FROM load_forecasts')).toBe('2')
    await expect.poll(() => sql('SELECT count(*) FROM peak_strategies')).toBe('1')

    await page.goto('/#/energy')
    await login(page, 'dispatcher', DEV_PASSWORD)
    await expect(page.getByText(/预测更新于/)).toBeVisible()
    await expect(page.locator('.en-strategy')).toContainText('空调调 2 ℃')
    await expect(page.locator('.en-strategy')).toContainText('待采纳')
    await checkPage(page)
    expect(sql('SELECT count(*) FROM device_commands')).toBe('0')

    await page.getByRole('button', { name: '采纳方案' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '采纳并下发' }).click()
    await expect.poll(() => sql(`SELECT count(*) FROM device_commands WHERE status = 'SUCCEEDED'`), { timeout: 15_000 }).toBe('5')
    const done = page.locator('.en-strategy').getByText('执行成功')
    await expect(done).toHaveCount(5) // 页面自己更新
    await page.reload()
    await expect(done).toHaveCount(5)

    await page.goto('/#/access')
    await expect(page.getByText('人员通行趋势')).toBeVisible()
    await expect(page.locator('.card', { hasText: '人员通行趋势' }).locator('canvas')).toBeVisible()
    await expect(page.getByText('离园暂无预测')).toHaveCount(0)
    await checkPage(page)
    expect(errors).toEqual([])
  } finally {
    await sim.stop()
  }
})

test('诊断结果显示在设备台账，好了就去掉', async ({ page }) => {
  const errors = watch(page)
  const sim = await startSimulator({ database: 'park_e2e', prefix: 'park-e2e', port: null })
  try {
    await sim.set('P1-TR2.oil_temp_c', 96)
    await expect.poll(() => sql('SELECT count(*) FROM v_point_abnormal')).toBe('1')
    await sim.diagnose()
    await expect.poll(() => sql('SELECT count(*) FROM devices WHERE health_note IS NOT NULL')).toBe('1')

    await page.goto('/#/ops/devices')
    await login(page, 'dispatcher', DEV_PASSWORD)
    const todo = page.locator('.card', { hasText: '需处理' })
    await expect(todo).toContainText('模型诊断 温度不正常，去现场检查')
    await page.getByPlaceholder('编号 / 名称 / 型号').fill('2#干式变压器')
    const row = page.getByRole('row').filter({ hasText: '2#干式变压器' })
    await expect(row.getByRole('cell').last()).toHaveText('60')
    await row.click()
    const box = page.getByRole('dialog', { name: '2#干式变压器' })
    await expect(box).toContainText('60 分')
    await expect(box).toContainText('温度不正常，去现场检查')
    await checkPage(page)

    await sim.set('P1-TR2.oil_temp_c', undefined)
    await expect.poll(() => sql('SELECT count(*) FROM v_point_abnormal')).toBe('0')
    await sim.diagnose()
    await expect.poll(() => sql('SELECT count(*) FROM devices WHERE health_note IS NOT NULL')).toBe('0')
    await page.reload()
    await expect(todo).toBeVisible()
    await expect(todo).not.toContainText('模型诊断')
    expect(errors).toEqual([])
  } finally {
    await sim.stop()
  }
})
