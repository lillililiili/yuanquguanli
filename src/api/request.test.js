import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, get, newKeeper, post, setCsrfToken } from './request'
import { ui } from '../bus'

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
afterEach(() => vi.unstubAllGlobals())

describe('统一请求', () => {
  it('只取 data，空条件不带上', async () => {
    const f = vi.fn(async () => reply({ code: 0, data: [1] }))
    vi.stubGlobal('fetch', f)
    expect(await get('/x', { a: '', b: null, c: 0, d: ['1', '2'] })).toEqual([1])
    expect(f.mock.calls[0][0]).toBe('/api/v1/x?c=0&d=1&d=2')
  })
  it('新增带上防重复编号和 CSRF', async () => {
    const f = vi.fn(async () => reply({ code: 0, data: null }))
    vi.stubGlobal('fetch', f)
    setCsrfToken('t')
    await post('/x', { a: 1 }, 'k')
    expect(f.mock.calls[0][1].headers).toMatchObject({ 'Idempotency-Key': 'k', 'X-CSRF-Token': 't' })
  })
  it('登录过期时通知页面', async () => {
    vi.stubGlobal('fetch', async () => reply({ code: 40101, message: '请先登录', traceId: 'z' }, 401))
    const seen = vi.fn()
    const off = ui.on('login-expired', seen)
    await expect(get('/x')).rejects.toMatchObject({ code: 40101, message: '登录过期，刚才没成功，请重试', traceId: 'z' })
    expect(seen).toHaveBeenCalledOnce()
    off()
  })
  it('连不上、回的不是 JSON，都给中文提示', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    await expect(get('/x')).rejects.toThrow('连不上服务器')
    vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 }))
    await expect(get('/x')).rejects.toBeInstanceOf(ApiError)
    await expect(get('/x')).rejects.toThrow('服务器没有正常响应')
  })
})

it('内容没改，重试时编号不变；改了就换', () => {
  const key = newKeeper()
  const a = key({ n: 1 })
  expect(key({ n: 1 })).toBe(a)
  expect(key({ n: 2 })).not.toBe(a)
})
