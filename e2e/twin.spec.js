// P03 园区、P04 楼栋、P05 楼层设备。设备由模拟器扮演，指令真的走一圈
import { expect, test } from '@playwright/test'
import { startSimulator } from '../tools/device-simulator/index.mjs'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

const clean = () => sql(`DELETE FROM events WHERE event_no LIKE 'E2E-TW%'; DELETE FROM device_commands;
  DELETE FROM energy_hourly; DELETE FROM energy_daily; DELETE FROM point_latest; DELETE FROM point_readings; DELETE FROM device_states;
  UPDATE gateways SET online = false, last_seen_at = NULL`)
test.beforeEach(clean)
test.afterAll(clean)

const id = (table, where) => sql(`SELECT id FROM ${table} WHERE deleted_at IS NULL AND ${where}`)
const floorOf = (code, no) => {
  const building = id('buildings', `code = '${code}'`)
  return `/#/twin/${building}/${id('floors', `building_id = ${building} AND floor_no = ${no}`)}`
}
async function enter(page, path = '/#/twin', username = 'admin') {
  await page.goto(path)
  await login(page, username, username === 'admin' ? ADMIN.password : DEV_PASSWORD)
}
const addEvent = (no, title, level, point) => sql(`
  INSERT INTO events (event_no, title, category, level, source, dedup_key, device_id, building_id, floor_id, room_id, occurred_at)
  SELECT 'E2E-TW${no}', '${title}', 'DEVICE', '${level}', 'RULE', 'e2e-tw${no}', id, building_id, floor_id, room_id, now()
  FROM devices WHERE point_code = '${point}' AND deleted_at IS NULL`)

test('从园区一层层点到设备，数和台账对得上，刷新还在', async ({ page }) => {
  const errors = watch(page)
  addEvent(1, '办公室温度偏高', 'IMPORTANT', 'B1-F3-AC2')
  sql(`INSERT INTO device_states (device_id, connection, display_status) SELECT id, 'OFFLINE', 'OFFLINE' FROM devices WHERE point_code = 'B1-F3-LIGHT1'`)
  await enter(page)
  const office = page.locator('.tw-building', { hasText: '综合办公楼' })
  const total = sql(`SELECT count(*) FROM devices d JOIN buildings b ON b.id = d.building_id WHERE b.code = 'B1' AND d.deleted_at IS NULL`)
  await expect(office).toContainText(`${total} 台设备 · 1 台离线`)
  await expect(office).toContainText('1 条告警')
  await expect(page.locator('.tw-building', { hasText: '储能站' })).toContainText('未装表')
  await checkPage(page)

  // 地图上点楼栋也能进去
  const pin = page.locator('.tw-map').getByRole('button', { name: /研发中心/ })
  await pin.click()
  await expect(page.locator('.park-building h3')).toHaveText('研发中心')
  await page.goBack()
  await office.click()
  await expect(page.locator('.tw-facts')).toContainText(`设备${total}台`)
  await expect(page.locator('.tw-event')).toContainText('办公室温度偏高')
  await expect(page.locator('.card', { hasText: '今日分层用电' }).last()).toContainText('暂无数据') // 电表没读数，不画空图
  const third = page.locator('.park-levels button', { hasText: '3F' })
  await expect(third).toContainText('1 条告警')
  await expect(third).toContainText('1 台离线')
  await checkPage(page)
  await page.getByRole('button', { name: '楼层透视' }).click()
  await page.getByRole('button', { name: '查看 3F' }).press('Enter')

  await expect(page.locator('.fl-room.danger')).toContainText('302')
  await expect(page.locator('.fl-room.offline')).toContainText('1 台离线')
  await expect(page.locator('.fl-room', { hasText: '303' })).toContainText('台没有读数') // 没上报过的不说正常
  await expect(page.getByText('办公室温度偏高')).toHaveCount(1)
  await page.getByRole('button', { name: /只看异常设备/ }).click()
  await page.getByRole('button', { name: '设备清单' }).click()
  await expect(page.locator('.fl-list tbody tr')).toHaveCount(2)
  await page.getByRole('button', { name: /^暖通/ }).click()
  await page.getByLabel('搜索设备').fill('302')
  await expect(page.locator('.fl-list tbody tr')).toHaveCount(1)
  await page.locator('.fl-list tbody tr').click()
  await expect(page.locator('.tw-device')).toContainText('B1-AC-')
  await checkPage(page)
  await page.reload()
  await expect(page.locator('.tw-device')).toContainText('302 空调末端')
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)

  await page.getByRole('button', { name: '查看事件' }).click()
  await expect(page).toHaveURL(/#\/events\/pending\/\d+/)
  await page.goBack()
  await page.getByLabel('上一层').click()
  await expect(page.locator('.fl-toolbar h2')).toHaveText('综合办公楼 · 4F')
  expect(errors).toEqual([])
})

test('远程操作：设备回执了才算成功，拒绝时写明原因', async ({ page }) => {
  const errors = watch(page)
  const sim = await startSimulator({ database: 'park_e2e', prefix: 'park-e2e', port: null })
  try {
    const ac = id('devices', `point_code = 'B2-F5-AC1'`)
    await expect.poll(() => sql(`SELECT count(*) FROM device_states WHERE device_id = ${ac} AND connection = 'ONLINE'`), { timeout: 20_000 }).toBe('1')
    await enter(page, `${floorOf('B2', 5)}/${ac}`, 'dispatcher')
    await expect(page.locator('.tw-points')).toContainText('室内温度')
    await page.getByRole('button', { name: '1 小时' }).click()
    await expect(page.locator('.tw-trend canvas')).toBeVisible()
    const box = page.getByRole('dialog')
    const before = Number(sql(`SELECT round(l.value_num) FROM point_latest l JOIN device_points p ON p.id = l.point_id WHERE p.device_id = ${ac} AND p.code = 'set_temp_c'`))
    await page.getByRole('button', { name: '提高温度' }).click()
    await page.getByRole('button', { name: '设定', exact: true }).click()
    await box.getByRole('button', { name: '下发' }).click()
    await expect(box.getByRole('alert')).toHaveText('请填写原因')
    await box.getByLabel(/^原因/).fill('有人反映偏冷')
    await checkPage(page)
    await box.getByRole('button', { name: '下发' }).dblclick()
    await expect(box).toBeHidden()
    await expect(page.locator('.tw-command')).toHaveCount(1)
    await expect(page.locator('.tw-command')).toContainText('执行成功')
    expect(sql(`SELECT count(*) || reason FROM device_commands GROUP BY reason`)).toBe('1有人反映偏冷')
    await expect(page.getByRole('button', { name: /^设定温度/ })).toContainText(`${before + 1} ℃`)

    sim.setAckMode('fail')
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await box.getByLabel(/^原因/).fill('下班了')
    await box.getByRole('button', { name: '下发' }).click()
    await expect(page.locator('.tw-command').first()).toContainText('执行失败')
    await checkPage(page)
    await page.reload()
    await expect(page.locator('.tw-command')).toHaveCount(2)

    // 供配电设备只能看
    const cabinet = id('devices', `point_code = 'P1-CAB1'`)
    await page.goto(`${floorOf('P1', 1)}/${cabinet}`)
    await expect(page.locator('.tw-points')).toContainText('开关位置')
    await expect(page.getByText('设备操作')).toHaveCount(0)
    await checkPage(page)
  } finally {
    await sim.stop()
  }
  expect(errors.filter((e) => !/status of 4(00|22)/.test(e))).toEqual([])
})

test('接口失败能重试，地址不对有提示，没权限进不来', async ({ page }) => {
  const errors = watch(page, [api(500), api(404), api(403)])
  let broken = true
  await page.route('**/api/v1/buildings/status', (route) => (broken ? route.fulfill({ status: 500, json: { code: 50000, message: '系统出错' } }) : route.continue()))
  await enter(page)
  await expect(page.getByRole('button', { name: '重试' })).toBeVisible()
  broken = false
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.locator('.tw-building')).toHaveCount(7)
  await page.goto('/#/twin/999')
  await expect(page.getByText('没有这栋楼')).toBeVisible()
  await page.goto(floorOf('B1', 1).replace(/twin\/\d+/, 'twin/' + id('buildings', `code = 'B2'`)))
  await expect(page.getByText('没有这一层')).toBeVisible()
  await page.goto(floorOf('B1', 1) + '/999')
  await expect(page.getByText('这台设备不在这一层')).toBeVisible()
  await page.evaluate(() => localStorage.clear())
  await page.context().clearCookies()
  await page.goto('/')
  await enter(page, '/#/twin', 'viewer')
  await expect(page.getByText('没有权限看这一页')).toBeVisible()
  expect(errors).toEqual([])
})
