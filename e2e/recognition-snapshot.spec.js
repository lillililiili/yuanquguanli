// 抓拍图：模拟器扮演视频识别服务报一条带图的，值班的人在识别记录里看图复核
import { expect, test } from '@playwright/test'
import { startSimulator } from '../tools/device-simulator/index.mjs'
import { checkPage, login, watch } from './checks'
import { DEV_PASSWORD, sql } from './db.mjs'

const clean = () => sql(`DELETE FROM recognition_records; DELETE FROM files WHERE biz_type = 'camera_snapshot';
  DELETE FROM energy_hourly; DELETE FROM energy_daily; DELETE FROM power_minutely; DELETE FROM power_quality_records;
  UPDATE power_point_maps SET last_value = NULL, last_quality = NULL, last_collected_at = NULL;
  DELETE FROM point_latest; DELETE FROM point_readings; DELETE FROM device_states; UPDATE gateways SET online = false, last_seen_at = NULL`)
test.beforeEach(clean)
test.afterAll(clean)

test('识别记录里看得到抓拍图，图坏了只是没有图，刷新还在', async ({ page }) => {
  const errors = watch(page)
  const sim = await startSimulator({ database: 'park_e2e', prefix: 'park-e2e', port: null })
  try {
    const seen = { cameraChannelNo: 'E1-CAM', algorithmCode: 'ABNORMAL', confidencePct: 93 }
    await sim.recognition({ ...seen, resultCode: 'PERSON' })
    await sim.recognition({ ...seen, resultCode: 'VEHICLE', snapshot: '不是图' })
    await expect.poll(() => sql('SELECT count(*) FROM recognition_records')).toBe('2')
  } finally {
    await sim.stop()
  }
  expect(sql(`SELECT count(*) FROM files WHERE biz_type = 'camera_snapshot' AND biz_id IS NOT NULL AND uploaded_by IS NULL`)).toBe('1')

  await page.goto('/#/security/records')
  await login(page, 'dispatcher', DEV_PASSWORD)
  const list = page.getByRole('dialog', { name: '识别记录' }).first()
  for (const refresh of [false, true]) {
    if (refresh) await page.reload()
    await list.getByRole('cell', { name: '人员', exact: true }).click()
    const photo = page.getByAltText('储能站摄像机的抓拍')
    await expect.poll(() => photo.evaluate((i) => i.naturalWidth)).toBe(960)
    await checkPage(page)
  }
  await page.reload()
  await list.getByRole('cell', { name: '车辆', exact: true }).click()
  await expect(page.getByText('置信度').last()).toBeVisible()
  await expect(page.getByAltText('储能站摄像机的抓拍')).toHaveCount(0)
  expect(errors).toEqual([])
})
