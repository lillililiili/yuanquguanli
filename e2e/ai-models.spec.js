// P18 AI 模型。真模型服务还没有（Q06），这里起一个假的，只用来测
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'
import { api, checkPage, login, watch } from './checks'
import { ADMIN, DEV_PASSWORD, sql } from './db.mjs'

let server, base, status
test.beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume()
    const ok = req.headers.authorization === 'Bearer sk-e2e-123456'
    res.writeHead(ok ? status : 401, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '连接正常' } }], usage: { prompt_tokens: 9, completion_tokens: 3 } }))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}/v1`
})
test.afterAll(() => server.close())
test.beforeEach(() => {
  status = 200
  sql('DELETE FROM ai_call_logs; DELETE FROM ai_model_evaluations; DELETE FROM ai_models')
})

const row = (page, name) => page.getByRole('row', { name: new RegExp(name) })

test('登记、测试、启用、评测、停用、删除', async ({ page }) => {
  const errors = watch(page, [api(400)])
  await page.goto('/#/system/models')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.getByText('还没有登记模型')).toBeVisible()
  await page.getByRole('button', { name: '登记模型' }).click()
  const box = page.getByRole('dialog', { name: '登记模型' })
  await box.getByRole('button', { name: '保存' }).click()
  await expect(box.getByText('请输入模型名称')).toBeVisible()
  await box.getByLabel(/^模型名称/).fill('通义千问')
  await box.getByLabel(/^版本/).fill('2.5')
  await box.getByLabel(/^提供方/).fill('单位内网')
  await box.getByLabel(/^服务地址/).fill(base)
  await box.getByLabel(/^模型标识/).fill('qwen-14b')
  await box.getByLabel(/^密钥/).fill('sk-wrong')
  await box.getByRole('button', { name: '保存' }).dblclick()
  await expect(box).toBeHidden()
  await page.reload()
  const model = row(page, '通义千问')
  await expect(model).toHaveCount(1)
  await expect(model).toContainText('待测试')

  await model.getByRole('button', { name: '测试' }).click()
  await expect(model).toContainText('测试失败')
  await expect(model).toContainText('密钥不对')
  await model.getByRole('button', { name: '修改' }).click()
  const edit = page.getByRole('dialog', { name: '修改模型' })
  await expect(edit.getByLabel(/^密钥/)).toHaveValue('')
  await edit.getByLabel(/^密钥/).fill('sk-e2e-123456')
  await edit.getByRole('button', { name: '保存' }).click()
  await expect(model).toContainText('待测试')
  await model.getByRole('button', { name: '测试' }).click()
  await expect(model).toContainText('测试通过')
  await model.getByRole('button', { name: '启用' }).click()
  await expect(model).toContainText('已启用')
  await expect(model.getByRole('button', { name: '删除' })).toHaveCount(0)

  await model.getByRole('button', { name: '评测' }).click()
  const evaluation = page.getByRole('dialog', { name: '通义千问 评测' })
  await expect(evaluation.getByText('还没有评测')).toBeVisible()
  await evaluation.getByLabel(/^数据集/).fill('问答一百题')
  await evaluation.getByLabel(/^样本数/).fill('100')
  await evaluation.getByLabel(/^结果/).fill('86.5')
  await evaluation.getByLabel(/^评测日期/).fill('2026-12-01')
  await evaluation.getByRole('button', { name: '登记评测' }).click()
  await expect(evaluation.getByRole('row', { name: /2026-12-01 问答一百题 100 准确率 86.5%/ })).toBeVisible()
  await checkPage(page)
  await evaluation.getByRole('button', { name: '关闭窗口' }).click()
  await page.reload()
  await expect(model).toContainText('准确率 86.5%')
  await page.setViewportSize({ width: 1366, height: 768 })
  await checkPage(page)

  await model.getByRole('button', { name: '停用' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '停用' }).click()
  await expect(model).toContainText('测试通过')
  await model.getByRole('button', { name: '删除' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '删除' }).click()
  await expect(page.getByText('还没有登记模型')).toBeVisible()
  expect(errors).toEqual([])
})

test('没权限的打不开；接口断开能重试', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage()
  await other.goto('/#/system/models')
  await login(other, 'leader', DEV_PASSWORD)
  await expect(other.getByText('没有权限看这一页')).toBeVisible()
  expect((await other.request.get('/api/v1/ai/models')).status()).toBe(403)
  await other.context().close()

  await page.route('**/api/v1/ai/models?*', (r) => r.abort())
  await page.goto('/#/system/models')
  await login(page, ADMIN.username, ADMIN.password)
  await expect(page.getByText('连不上服务器，请检查网络后重试')).toBeVisible()
  await page.unroute('**/api/v1/ai/models?*')
  await page.getByRole('button', { name: '重试' }).click()
  await expect(page.getByText('还没有登记模型')).toBeVisible()
})
