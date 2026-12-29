import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { dateTime, num, shortId } from './format'
import { can } from './session'
import { NAV, OTHER, findPage, openPages, pickTab } from './nav'
import { TABS } from './pages/registry'
import { usePolling } from './components/base'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

it('时间转成北京时间，没有就显示横线', () => {
  expect(dateTime('2026-12-29T16:30:05Z')).toBe('2026-12-30 00:30:05')
  expect(dateTime(null)).toBe('—')
  expect(num(null)).toBe('—')
  expect(num(0)).toBe('0')
  expect(shortId('1234567890abcdef1234')).toContain('12345678')
})

describe('权限和导航', () => {
  it('有其中一项权限就行', () => {
    expect(can(['a'], ['a', 'b'])).toBe(true)
    expect(can(['a'], 'b')).toBe(false)
    expect(can([], null)).toBe(true)
  })
  const tabs = [
    { page: 'ops', tab: 'devices', need: 'ops:view' },
    { page: 'ops', tab: 'orders', need: ['ops:view', 'event:dispatch'] },
  ]
  it('正式版只显示做好的页面，本机开发把没做好的也列出来', () => {
    const all = [...NAV, ...OTHER]
    const names = (perms, dev) => openPages(all, tabs, perms, dev).map((p) => p.key)
    expect(names(['ops:view', 'power:view'], false)).toEqual(['ops'])
    expect(names(['power:view'], false)).toEqual([])
    expect(names(['power:view'], true)).toEqual(['power', 'mobile'])
  })
  it('地址里认出页签和参数', () => {
    expect(pickTab(tabs, ['orders', '12'])).toEqual({ tab: tabs[1], params: ['12'] })
    expect(pickTab(tabs, ['12'])).toEqual({ tab: tabs[0], params: ['12'] })
  })
  it('自动登记的页签都写全了，也不重名', () => {
    const keys = TABS.map((t) => t.page + '/' + t.tab)
    expect(new Set(keys).size).toBe(keys.length)
    for (const t of TABS) expect(findPage(t.page) && t.name && t.order && 'need' in t, t.page + '/' + t.tab).toBeTruthy()
  })
})

describe('定时取数', () => {
  afterEach(() => vi.useRealTimers())
  it('切到后台就停，切回来马上取一次', async () => {
    vi.useFakeTimers()
    let hidden = false
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    const load = vi.fn(async () => {})
    const Demo = () => (usePolling(load, 1000), null)
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Demo />))
    expect(load).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(load).toHaveBeenCalledTimes(2)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(load).toHaveBeenCalledTimes(2)
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    expect(load).toHaveBeenCalledTimes(3)
    await act(async () => root.unmount())
    await vi.advanceTimersByTimeAsync(5000)
    expect(load).toHaveBeenCalledTimes(3)
  })
})
