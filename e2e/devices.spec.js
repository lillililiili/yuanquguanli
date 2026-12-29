// P13 设备台账和接入网关。开发用的设备在 db/devdata，读数直接写进库里
import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

const clean = () => sql(`
  DELETE FROM device_points WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'E2E-%');
  DELETE FROM device_locations WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'E2E-%');
  DELETE FROM devices WHERE asset_no LIKE 'E2E-%'; DELETE FROM gateways WHERE code LIKE 'E2E-%'`)
test.beforeEach(clean)
test.afterEach(() => sql(`DELETE FROM point_latest; DELETE FROM device_states`))
test.afterAll(clean)

async function enter(page, username = 'admin', path = '/#/ops/devices') {
  await page.goto(path)
  await login(page, username, username === 'admin' ? ADMIN.password : DEV_PASSWORD)
}
const row = (page, name) => page.locator('.data-table tbody tr', { hasText: name })

test('新增、修改、配测点、停用，刷新后还在', async ({ page }) => {
  const errors = watch(page, [api(400), api(409)])
  await enter(page)
  await page.getByRole('button', { name: '新增设备' }).click()
  let box = page.getByRole('dialog')
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('请填资产编号')).toBeVisible()
  await box.getByLabel(/^资产编号/).fill('E2E-FAN-1')
  await box.getByLabel(/^名称/).fill('地下室排风机')
  await box.getByLabel(/^类型/).selectOption({ label: '风机' })
  await box.getByLabel(/^子系统/).selectOption({ label: '楼宇自控' })
  await box.getByLabel(/^楼栋/).selectOption({ label: '综合办公楼' })
  await box.getByLabel(/^楼层/).selectOption({ label: '1F' })
  await box.getByLabel(/^房间/).selectOption({ label: '101 入口大厅' })
  await box.getByLabel(/^投运日期/).fill('2025-03-01')
  await box.getByLabel('重点设备').check()
  await box.getByRole('button', { name: '加一项' }).click()
  await box.getByLabel('第 1 项名称').fill('额定功率')
  await box.getByLabel('第 1 项数值').fill('5.5 kW')
  await checkPage(page)
  await box.getByRole('button', { name: '保存' }).dblclick()
  await expect(box).toBeHidden()
  expect(sql(`SELECT count(*) FROM devices WHERE asset_no = 'E2E-FAN-1'`)).toBe('1')

  await page.getByPlaceholder('编号 / 名称 / 型号').fill('e2e-')
  await expect(row(page, '地下室排风机')).toContainText('综合办公楼 · 1F · 入口大厅')
  await page.reload()
  await row(page, '地下室排风机').click()
  box = page.getByRole('dialog')
  await expect(box).toContainText('5.5 kW')
  await expect(box.getByText('还没有配测点')).toBeVisible()
  await checkPage(page)

  await box.getByRole('button', { name: '配测点' }).click()
  box = page.getByRole('dialog', { name: '地下室排风机的测点' })
  await box.getByRole('button', { name: '加一个测点' }).click()
  await box.getByLabel('第 1 行名称').fill('电流')
  await box.getByLabel('第 1 行代码').fill('current_a')
  await box.getByLabel('第 1 行单位').fill('A')
  await box.getByLabel('第 1 行网关', { exact: true }).selectOption({ label: '楼宇自控网关' })
  await box.getByLabel('第 1 行正常上限').fill('12')
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('请填地址')).toBeVisible()
  await checkPage(page)
  await box.getByLabel('第 1 行网关里的地址').fill('E2E-FAN-1.current_a')
  await box.getByRole('button', { name: '保存' }).click()
  box = page.getByRole('dialog', { name: '地下室排风机' })
  await expect(box.getByRole('row', { name: /电流/ })).toContainText('≤ 12 A')

  await box.getByRole('button', { name: '修改' }).click()
  box = page.getByRole('dialog', { name: '修改设备' })
  await expect(box.getByLabel(/^房间/)).toHaveValue(/\d/)
  await box.getByLabel(/^名称/).fill('地下室送风机')
  await box.getByLabel(/^楼层/).selectOption('')
  await box.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('dialog', { name: '地下室送风机' })).toBeVisible()
  await page.reload()
  await expect(row(page, '地下室送风机')).toContainText('综合办公楼')
  await expect(row(page, '地下室送风机')).not.toContainText('1F')

  await page.getByRole('button', { name: '停用' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '停用' }).click()
  await expect(page.getByText('没有找到')).toBeVisible()
  await page.reload()
  await expect(page.getByText('没有找到')).toBeVisible()
  expect(errors).toEqual([])
})

test('重点设备：偏离的先显示，曲线、断线、筛选和导出', async ({ page }) => {
  const errors = watch(page)
  sql(`INSERT INTO device_states (device_id, connection, display_status, last_collected_at)
      SELECT id, 'ONLINE', 'ONLINE', now() FROM devices WHERE point_code IN ('P1-TR1', 'E1-BMS');
    UPDATE device_points SET normal_max = 80 WHERE code = 'oil_temp_c';
    INSERT INTO point_latest (point_id, device_id, value_num, quality, collected_at, received_at)
      SELECT p.id, p.device_id, CASE p.code WHEN 'oil_temp_c' THEN 86.5 ELSE 401.25 END, 'GOOD', now(), now()
      FROM device_points p JOIN devices d ON d.id = p.device_id WHERE d.point_code = 'P1-TR1';
    SELECT ensure_point_partition((now() AT TIME ZONE 'Asia/Shanghai')::date), ensure_point_partition((now() AT TIME ZONE 'Asia/Shanghai')::date - 1);
    INSERT INTO point_readings (point_id, collected_at, received_at, value_num, quality)
      SELECT p.id, m, m, 70 + extract(minute FROM m) / 4, 'GOOD' FROM device_points p JOIN devices d ON d.id = p.device_id,
        generate_series(date_trunc('minute', now()) - interval '50 minutes', now(), interval '1 minute') m
      WHERE d.point_code = 'P1-TR1' ON CONFLICT DO NOTHING`)
  await enter(page, 'dispatcher')
  await expect(page.getByLabel('选择重点设备')).toHaveValue(sql(`SELECT id FROM devices WHERE point_code = 'P1-TR1' AND deleted_at IS NULL`))
  await expect(page.getByRole('button', { name: /温度.*偏高.*86\.5/ })).toBeVisible()
  await expect(page.locator('.dv-warn')).toContainText('温度偏高 86.5 ℃')
  await expect(page.locator('.dv-kpis')).toContainText('1 台读数偏离')
  await page.getByRole('button', { name: /温度.*偏高/ }).click()
  await expect(page.locator('.dv-trend canvas')).toBeVisible()
  await checkPage(page)
  await page.getByRole('button', { name: '7 天' }).click()
  await expect(page.getByText('这段时间没有读数')).toBeVisible()
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)

  await page.getByRole('button', { name: '新建维保工单' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('P1-TRANSFORMER-001')
  await box.getByLabel(/^名称/).fill('E2E 检查散热')
  await box.getByLabel(/^类型/).selectOption({ label: '计划保养' })
  await box.getByLabel(/^负责人/).selectOption(sql(`SELECT id FROM users WHERE username = 'maintainer'`))
  await box.getByRole('button', { name: '派单' }).click()
  await expect(box).toBeHidden()
  sql(`UPDATE work_orders SET status = 'COMPLETED', completed_at = '2026-11-15 10:00+08' WHERE title = 'E2E 检查散热'`)

  // 没接上的不说读数正常
  await page.getByRole('button', { name: /^配电柜/ }).click()
  await expect(page.getByText('收不到这台设备的读数')).toBeVisible()

  await page.getByRole('button', { name: /^重点设备/ }).click()
  const keys = sql(`SELECT count(*) FROM devices WHERE is_key AND deleted_at IS NULL`)
  await expect(page.locator('.pager')).toContainText(`共 ${keys} 条`)
  await page.getByLabel('类型', { exact: true }).selectOption({ label: '变压器' })
  await expect(page.locator('.data-table tbody tr')).toHaveCount(2)
  await expect(row(page, '1#干式变压器')).toContainText('2026-11-15') // 最近维保
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出' }).click()])
  expect(file.suggestedFilename()).toBe('设备台账.xlsx')
  const xml = execFileSync('unzip', ['-p', await file.path(), 'xl/worksheets/sheet1.xml'], { encoding: 'utf8' })
  expect(xml.match(/<row /g)).toHaveLength(3)

  await page.getByRole('button', { name: '接入信息' }).click()
  await expect(page.getByRole('dialog').getByRole('row')).toHaveCount(8)
  await checkPage(page)
  expect(errors).toEqual([])
})

test('导入：有错不让导，改好了一起进', async ({ page }) => {
  const errors = watch(page)
  await enter(page)
  await page.getByRole('button', { name: '导入', exact: true }).click()
  const box = page.getByRole('dialog')
  const [template] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: '下载模板' }).click()])
  expect(template.suggestedFilename()).toBe('设备导入模板.xlsx')
  const pick = (rows) => box.getByLabel('文件').setInputFiles({ name: '设备.xlsx', mimeType: 'application/octet-stream', buffer: excel(rows) })
  const head = ['资产编号', '名称', '类型', '子系统', '楼栋', '楼层']
  const good = Array.from({ length: 26 }, (_, i) => [`E2E-IMP-${i + 1}`, `导入风机 ${i + 1}`, '风机', '楼宇自控', '研发中心', '2F'])
  await pick([head, ...good, ['E2E-IMP-1', '', '飞机', '楼宇自控', '研发中心', '20F']])
  await box.getByRole('button', { name: '检查' }).click()
  await expect(box.getByRole('alert')).toContainText('共 27 台，1 台有错')
  await expect(box.getByText('研发中心没有“20F”')).toBeVisible()
  await checkPage(page)
  await pick([head, ...good])
  await box.getByRole('button', { name: '检查' }).click()
  await box.getByRole('button', { name: '导入 26 台' }).click()
  await expect(box).toBeHidden()
  await page.getByPlaceholder('编号 / 名称 / 型号').fill('E2E-IMP')
  await expect(page.locator('.pager')).toContainText('共 26 条')
  await checkPage(page)
  expect(errors).toEqual([])
})

test('网关：密钥只显示一次，还有测点时不能删', async ({ page }) => {
  const errors = watch(page, [api(409)])
  await enter(page, 'admin', '/#/ops/gateways')
  await page.getByRole('button', { name: '新增网关' }).click()
  let box = page.getByRole('dialog')
  await box.getByLabel(/^编号/).fill('E2E-GW')
  await box.getByLabel(/^名称/).fill('测试网关')
  await box.getByLabel(/^子系统/).selectOption({ label: '消防' })
  await box.getByRole('button', { name: '保存' }).click()
  const first = await page.getByRole('textbox', { name: '密钥' }).inputValue()
  expect(first.length).toBeGreaterThan(20)
  await checkPage(page)
  await page.getByRole('button', { name: '我已记下' }).click()
  const mine = page.getByRole('row', { name: /E2E-GW/ })
  await expect(mine).toContainText('没连过')
  await page.reload()
  expect(await page.content()).not.toContain(first)
  await mine.getByRole('button', { name: '重置密钥' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '重置' }).click()
  expect(await page.getByRole('textbox', { name: '密钥' }).inputValue()).not.toBe(first)
  await page.getByRole('button', { name: '我已记下' }).click()
  await mine.getByRole('button', { name: '删除' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '删除' }).click()
  await expect(mine).toBeHidden()

  await page.getByRole('row', { name: /GW-BA/ }).getByRole('button', { name: '删除' }).click()
  box = page.getByRole('dialog')
  await box.getByRole('button', { name: '删除' }).click()
  await expect(box.getByRole('alert')).toContainText('还有测点在用')
  await box.getByRole('button', { name: '取消' }).click()
  await checkPage(page)
  expect(errors).toEqual([])
})

test('运维人员只能看；接口断了能重试', async ({ page }) => {
  const errors = watch(page, [api(500), /Failed to load/])
  await page.route('**/api/v1/devices/key', (r) => r.fulfill({ status: 500, json: { code: 50001, message: '系统出错，请重试', data: null, traceId: 'e2e' } }))
  await enter(page, 'maintainer')
  await expect(page.getByRole('alert')).toContainText('系统出错')
  await page.unroute('**/api/v1/devices/key')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByLabel('选择重点设备')).toBeVisible()
  for (const name of ['新增设备', '导入', '导出', '新建维保工单']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await page.locator('.data-table tbody tr').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('button', { name: '修改' })).toHaveCount(0)
  await page.goto('/#/ops/gateways')
  await expect(page.getByRole('button', { name: '新增网关' })).toHaveCount(0)
  expect(errors).toEqual([])
})

/** 拼一个最简单的 xlsx（不压缩的 zip） */
function excel(rows) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const cell = (v, r, c) => (v === '' ? '' : `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const ns = 'http://schemas.openxmlformats.org'
  return zip({
    '[Content_Types].xml': `${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="设备" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${head}<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join('')}</row>`).join('')}</sheetData></worksheet>`,
  })
}

function zip(files) {
  const parts = []
  const index = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name)
    const body = Buffer.from(text)
    const h = Buffer.alloc(26)
    h.writeUInt16LE(20, 0)
    h.writeUInt32LE(crc(body), 10)
    h.writeUInt32LE(body.length, 14)
    h.writeUInt32LE(body.length, 18)
    h.writeUInt16LE(n.length, 22)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), h, n, body)
    const tail = Buffer.alloc(16)
    tail.writeUInt32LE(at, 12)
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h.subarray(0, 26), tail.subarray(2), n)
    at += 30 + n.length + body.length
  }
  const dir = Buffer.concat(index)
  const end = Buffer.alloc(18)
  const count = Object.keys(files).length
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(dir.length, 8)
  end.writeUInt32LE(at, 12)
  return Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06', 'latin1'), end])
}

function crc(b) {
  let c = ~0
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return ~c >>> 0
}
