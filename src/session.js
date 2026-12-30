// 当前登录人。只放内存，刷新后向后端重新要。
import { useSyncExternalStore } from 'react'
import * as api from './api/system'
import { ApiError, LOGIN_EXPIRED, setCsrfToken, setExpired } from './api/request'
import { connect, disconnect, reconnect } from './api/push'
import { ui } from './bus'

// status: loading 正在确认 / in 已登录 / out 未登录 / error 连不上后端
// expired：登录过期。页面先留着不拆，重新登录后没保存的内容还在
let state = { status: 'loading', user: null, permissions: [], notice: '', expired: false }
const listeners = new Set()

function set(next) {
  state = { ...state, ...next }
  listeners.forEach((fn) => fn())
}

// 只记“这个浏览器登录过”，好让没登录的人直接看到登录页，不先发一次会失败的请求
const SEEN = 'park-signed-in'

function enter(me) {
  localStorage.setItem(SEEN, '1')
  setCsrfToken(me.csrfToken)
  const back = state.expired
  setExpired(false)
  set({ status: 'in', user: me.user, permissions: me.permissions, notice: '', expired: false })
  if (back) {
    reconnect()
    window.dispatchEvent(new Event('online')) // 页面上的数据马上重新取
  }
}

function leave(notice = '') {
  setCsrfToken(null)
  setExpired(false)
  disconnect()
  localStorage.removeItem(SEEN)
  set({ status: 'out', user: null, permissions: [], notice, expired: false })
}

export async function restore() {
  if (!localStorage.getItem(SEEN)) return leave()
  set({ status: 'loading' })
  try {
    enter(await api.me())
  } catch (e) {
    if (e instanceof ApiError && e.code === LOGIN_EXPIRED) leave()
    else set({ status: 'error', notice: e.message })
  }
}

export async function login(body) {
  enter(await api.login(body))
}

export async function logout() {
  try {
    await api.logout()
  } catch (e) {
    if (e.code !== LOGIN_EXPIRED) throw e
  }
  leave()
}

ui.on('login-expired', () => {
  if (state.status !== 'in' || state.expired) return
  setExpired(true)
  disconnect()
  set({ expired: true, notice: '登录已过期，请重新登录' })
})
ui.on('must-change-password', () => state.user && set({ user: { ...state.user, mustChangePassword: true } }))

// 推送被后端断开：还登录着就换上新权限再连，页面上正在填的内容不受影响；已失效时请求本身会退到登录页
ui.on('push-refused', async function check() {
  if (state.status !== 'in' || state.expired) return
  try {
    enter(await api.me())
    connect()
  } catch (e) {
    if (e.code !== LOGIN_EXPIRED) setTimeout(check, 5000)
  }
})

export function useSession() {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    () => state,
  )
}

/** 有没有其中一项权限。没写权限表示登录即可 */
export function can(permissions, need) {
  return !need || [need].flat().some((p) => permissions.includes(p))
}
