import { afterEach, expect, it, vi } from 'vitest'

const me = (permissions) => ({ code: 0, data: { user: { realName: '张' }, permissions, csrfToken: 'x' } })
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })
afterEach(() => vi.unstubAllGlobals())

it('推送被断开：还登录着就换上新权限重连，已失效就退到登录页', async () => {
  const sockets = []
  vi.stubGlobal('WebSocket', class {
    static OPEN = 1
    readyState = 1
    constructor() { sockets.push(this) }
    send() {}
    close() {}
  })
  const { restore, useSession } = await import('./session')
  const { subscribe } = await import('./api/push')
  const { createRoot } = await import('react-dom/client')
  const { act, createElement } = await import('react')
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  let now
  const Probe = () => ((now = useSession()), null)
  await act(async () => createRoot(document.createElement('div')).render(createElement(Probe)))

  localStorage.setItem('park-signed-in', '1')
  vi.stubGlobal('fetch', async () => reply(me(['a'])))
  await act(restore)
  subscribe('event', () => {})
  expect(sockets).toHaveLength(1)

  vi.stubGlobal('fetch', async () => reply(me(['a', 'b'])))
  sockets[0].readyState = 3
  await act(async () => sockets[0].onclose({ code: 4401 }))
  await vi.waitFor(() => expect(sockets).toHaveLength(2))
  expect(now).toMatchObject({ status: 'in', permissions: ['a', 'b'] })

  vi.stubGlobal('fetch', async () => reply({ code: 40101, message: '登录已过期，请重新登录' }, 401))
  sockets[1].readyState = 3
  await act(async () => sockets[1].onclose({ code: 4401 }))
  await vi.waitFor(() => expect(now.status).toBe('out'))
  expect(sockets).toHaveLength(2)
})
