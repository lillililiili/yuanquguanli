// P21 AI 助手和日报。真模型服务还没有（Q06），这里起一个假的，只用来测
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

let server, base, cut, slow
const asked = []
test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    const ask = JSON.parse(body)
    asked.push(ask)
    const text = ask.messages[0].content
    if (!ask.stream) {
      const content = text.includes('riskLevel')
        ? '{"riskLevel":"HIGH","summary":"变压器室偏热","causes":["可能是排风机停了"],"suggestions":["到现场看排风机"]}' : '有 1 件紧急事件要先处理。'
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ choices: [{ message: { content } }] }))
    }
    const no = /"序号":(\d+),"内容":"事件"/.exec(text)?.[1] || ''
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const send = (content) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
    if (slow) return send('正在想很久') // 不结束，等对方断开
    for (const s of ['<think>先看数据</think>', '园区', '运行正常', '。\n【来源', `:${no}】`]) {
      send(s)
      await new Promise((ok) => setTimeout(ok, 150))
    }
    if (cut) return res.destroy()
    res.end('data: [DONE]\n\n')
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}/v1`
})
test.afterAll(() => {
  server.close()
  sql('DELETE FROM chat_messages; DELETE FROM chat_sessions; DELETE FROM reports; DELETE FROM ai_call_logs; DELETE FROM ai_models')
})
test.beforeEach(() => {
  cut = slow = false
  asked.length = 0
  sql('DELETE FROM chat_messages; DELETE FROM chat_sessions; DELETE FROM reports; DELETE FROM ai_call_logs; DELETE FROM ai_model_evaluations; DELETE FROM ai_models')
})

const model = () => sql(`INSERT INTO ai_models (name, kind, base_url, model_code, version, needs_key, status)
  VALUES ('测试模型', 'CHAT', '${base}', 'qwen', '1', false, 'ENABLED')`)
const open = async (page) => {
  await page.getByRole('button', { name: 'AI 助手', exact: true }).click()
  return page.getByRole('dialog', { name: '园区 AI 助手' })
}

test('没配置模型时直说，管理员能去配置', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/#/system/departments')
  await login(page, ADMIN.username, ADMIN.password)
  const box = await open(page)
  await expect(box.getByText('还没有配置模型')).toBeVisible()
  await expect(box.getByLabel('问题')).toBeDisabled()
  await page.waitForTimeout(300)
  await checkPage(page)
  await box.getByRole('button', { name: '去配置' }).click()
  await expect(page.getByText('还没有登记模型')).toBeVisible()
  expect(errors).toEqual([])
})

test('提问、接着问、刷新还在、历史对话、删除', async ({ page }) => {
  model()
  const errors = watch(page)
  await page.goto('/#/system/departments')
  await login(page, ADMIN.username, ADMIN.password)
  let box = await open(page)
  await box.getByRole('button', { name: '今天用了多少电？' }).click()
  await expect(box.locator('.words')).toHaveText('园区运行正常。')
  await expect(box.getByRole('button', { name: '发送' })).toBeVisible() // 上一个答完才能接着问
  await box.getByLabel('问题').fill('昨天呢？')
  await box.getByLabel('问题').press('Enter')
  await expect(box.locator('.words')).toHaveCount(2)
  await expect(box.locator('.reply[aria-busy=true]')).toHaveCount(0)
  expect(asked[1].messages.map((m) => m.content)).toEqual(expect.arrayContaining(['今天用了多少电？', '园区运行正常。', '昨天呢？']))
  await checkPage(page)

  await page.reload()
  box = await open(page)
  await expect(box.locator('.words')).toHaveCount(2)
  await box.getByRole('button', { name: '新对话' }).click()
  await expect(box.getByText('您好，我是园区 AI 助手')).toBeVisible()
  await box.getByRole('button', { name: '历史对话' }).click()
  await checkPage(page)
  await box.getByRole('button', { name: /^今天用了多少电/ }).click()
  await expect(box.locator('.words')).toHaveCount(2)
  await box.getByRole('button', { name: '历史对话' }).click()
  await box.getByRole('button', { name: '删除对话 今天用了多少电？' }).click()
  await page.getByRole('dialog', { name: '删除对话' }).getByRole('button', { name: '删除', exact: true }).click()
  await expect(box.getByText('还没有对话')).toBeVisible()
  expect(errors).toEqual([])
})

test('回答断了有提示，能再问；接口断开能重试', async ({ page }) => {
  model()
  cut = true
  const errors = watch(page, [/ERR_FAILED/])
  await page.goto('/#/')
  await login(page, 'dispatcher', DEV_PASSWORD)
  await page.route('**/ai/chat/status', (r) => r.abort())
  const box = await open(page)
  await expect(box.getByText('连不上服务器')).toBeVisible()
  await page.unroute('**/ai/chat/status')
  await box.getByRole('button', { name: '重试' }).click()
  await box.getByLabel('问题').fill('在吗')
  await box.getByRole('button', { name: '发送' }).click()
  await expect(box.getByRole('alert')).toHaveText('回答中断，请重试')
  cut = false
  await box.getByLabel('问题').fill('再问一次')
  await box.getByRole('button', { name: '发送' }).click()
  await expect(box.locator('.words').last()).toHaveText('园区运行正常。')
  await expect(box.locator('.reply[aria-busy=true]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('回答时能停止；登录过期原地重新登录，问答还在', async ({ page }) => {
  model()
  slow = true
  const errors = watch(page, [api(401)])
  await page.goto('/#/system/departments')
  await login(page, ADMIN.username, ADMIN.password)
  const box = await open(page)
  await box.getByLabel('问题').fill('慢慢答')
  await box.getByLabel('问题').press('Enter')
  await expect(box.locator('.words')).toHaveText('正在想很久')
  await box.getByRole('button', { name: '停止' }).click()
  await expect(box.getByRole('alert')).toHaveText('已停止')
  slow = false
  await box.getByLabel('问题').fill('再问')
  await box.getByLabel('问题').press('Enter')
  await expect(box.locator('.words').last()).toHaveText('园区运行正常。')
  await expect(box.getByRole('button', { name: '发送' })).toBeVisible()
  await page.context().clearCookies()
  await box.getByLabel('问题').fill('过期了')
  await box.getByLabel('问题').press('Enter')
  await expect(page.locator('#login-error')).toHaveText('登录已过期，请重新登录')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.locator('#login-error')).toBeHidden()
  await expect(box.getByText('登录过期，刚才没成功，请重试')).toBeVisible()
  await expect(box.locator('.words').last()).toBeVisible()
  expect(errors).toEqual([])
})

test('用各模块的真数据提问、出日报、写研判草稿', async ({ page }) => {
  model()
  sql('TRUNCATE work_order_logs, work_orders, notifications, event_linkages, event_timelines, event_analyses, alarm_signals, events CASCADE')
  sql(`INSERT INTO events (event_no, title, category, level, source, dedup_key, occurred_at, building_name_snapshot)
    VALUES ('EV-AI-001', '变压器室温度过高', 'ENVIRONMENT', 'URGENT', 'SUBSYSTEM', 'EV-AI-001', now(), '1号配电房')`)
  const errors = watch(page, [api(409)])
  await page.goto('/#/system/departments')
  await login(page, ADMIN.username, ADMIN.password)
  let box = await open(page)
  await box.getByLabel('问题').fill('现在有哪些事件，和昨天比呢？')
  await box.getByLabel('问题').press('Enter')
  await expect(box.locator('.source')).toHaveCount(1)
  const told = asked[0].messages[0].content
  expect(told).toContain('变压器室温度过高')
  const data = JSON.parse(told.slice(told.indexOf('[{"序号"'), told.lastIndexOf(']') + 1))
  expect(data.filter((d) => d.内容 === '设备现状')).toHaveLength(1) // 只有今天的，不拿来冒充昨天
  await page.waitForTimeout(300)
  await checkPage(page)

  await box.getByRole('button', { name: '日报' }).click()
  const daily = page.getByRole('dialog', { name: '园区运行日报' })
  await daily.getByRole('button', { name: '生成日报' }).click()
  await expect(daily.getByText('有 1 件紧急事件要先处理。')).toBeVisible()
  const titles = await daily.locator('h4').evaluateAll((all) => all.map((h) => h.firstChild.textContent))
  expect(titles.slice(0, 2)).toEqual(['事件', '最近没归档的事件'])
  await expect(daily.locator('dl div', { hasText: '新增事件' }).locator('dd')).toHaveText(/^\d+ 件$/)
  await expect(daily.locator('dt', { hasText: /( 件| 台|kWh|%)$/ })).toHaveCount(0)
  const at = (t) => titles.indexOf(t)
  expect(at('设备现状')).toBeGreaterThan(0)
  expect(at('安防')).toBeGreaterThan(at('设备现状'))
  await checkPage(page)
  const yesterday = new Date(Date.now() + 8 * 3600e3 - 24 * 3600e3).toISOString().slice(0, 10)
  await daily.getByLabel('日期').fill(yesterday)
  await expect(daily.getByText('这一天还没有日报')).toBeVisible()
  await daily.getByRole('button', { name: '生成日报' }).click()
  await expect(page.getByText('这一天没有数据，生成不了日报').first()).toBeVisible() // 什么都没记到，不出一份全是 0 的
  sql(`INSERT INTO events (event_no, title, category, level, source, dedup_key, occurred_at)
    VALUES ('EV-AI-000', '昨天的事件', 'ENVIRONMENT', 'NORMAL', 'SUBSYSTEM', 'EV-AI-000', now() - interval '1 day')`)
  await daily.getByRole('button', { name: '生成日报' }).click()
  await expect(daily.locator('h4').first()).toBeVisible()
  await expect(daily.getByText('设备现状')).toHaveCount(0)
  await daily.getByRole('button', { name: '关闭窗口' }).click()

  await box.locator('.source').click()
  await expect(page).toHaveURL(/#\/events\/pending/)
  await expect(page.getByText('变压器室温度过高').first()).toBeVisible()

  const me = await (await page.request.get('/api/v1/auth/me')).json()
  const res = await page.request.post(`/api/v1/ai/events/${sql("SELECT id FROM events WHERE event_no = 'EV-AI-001'")}/analysis-draft`,
    { headers: { 'X-CSRF-Token': me.data.csrfToken } })
  expect((await res.json()).data).toMatchObject({ riskLevelText: '高', summary: '变压器室偏热', causes: ['可能是排风机停了'], modelName: '测试模型' })
  expect(asked.at(-1).messages[0].content).toMatch(/变压器室温度过高.*环境.*紧急/)
  expect(sql('SELECT count(*) FROM event_analyses')).toBe('0')
  sql('TRUNCATE events CASCADE')
  expect(errors).toEqual([])
})

test('日报：换日期、换版本、没数据显示横线、导出', async ({ page }) => {
  const content = (summary, v) => JSON.stringify({ summary, modelName: '测试模型', incomplete: false, sections: [
    { need: 'energy:view', title: '能源', dataAt: '2026-12-01T23:59:00+08:00', path: '#/energy', data: [{ name: '用电量 kWh', value: v }, { name: '光伏发电 kWh', value: null }] },
  ] })
  for (const [n, s, v] of [[1, '第一次写的小结。', 1000], [2, '用电比较平稳。', 1234.5]]) {
    sql(`INSERT INTO reports (type, report_date, version, content, data_until, created_at) VALUES
      ('DAILY', '2026-12-01', ${n}, '${content(s, v)}', '2026-12-02T00:00:00+08:00', now() + interval '${n} second')`)
  }
  const errors = watch(page)
  await page.goto('/#/system/departments')
  await login(page, ADMIN.username, ADMIN.password)
  await (await open(page)).getByRole('button', { name: '日报' }).click()
  const box = page.getByRole('dialog', { name: '园区运行日报' })
  await expect(box.getByText('这一天还没有日报')).toBeVisible()
  await box.getByLabel('日期').fill('2026-12-01')
  await expect(box.getByText('用电比较平稳。')).toBeVisible()
  await expect(box.getByText('1,234.5')).toBeVisible()
  await expect(box.locator('dd').last()).toHaveText('—')
  // 页头是白字，弹窗不能跟着变白
  await expect(box.locator('dd').first()).not.toHaveCSS('color', 'rgb(255, 255, 255)')
  await page.waitForTimeout(300)
  await checkPage(page)
  await box.getByLabel('版本').selectOption({ label: '第 1 版' })
  await expect(box.getByText('1,000')).toBeVisible()
  const file = page.waitForEvent('download')
  await box.getByRole('button', { name: '导出' }).click()
  expect((await file).suggestedFilename()).toBe('日报2026-12-01.xlsx')
  expect(errors).toEqual([])
})
