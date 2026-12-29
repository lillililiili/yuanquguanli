// 当前登录人。只放内存，刷新后向后端重新要。
import { useSyncExternalStore } from 'react'
import * as api from './api/system'
import { ApiError, LOGIN_EXPIRED, setCsrfToken } from './api/request'
import { disconnect } from './api/push'
import { ui } from './bus'

// status: loading 正在确认 / in 已登录 / out 未登录 / error 连不上后端
let state = { status: 'loading', user: null, permissions: [], notice: '' }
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
  set({ status: 'in', user: me.user, permissions: me.permissions, notice: '' })
}

function leave(notice = '') {
  setCsrfToken(null)
  disconnect()
  localStorage.removeItem(SEEN)
  set({ status: 'out', user: null, permissions: [], notice })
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

ui.on('login-expired', () => state.status === 'in' && leave('登录已过期，请重新登录'))
ui.on('must-change-password', () => state.user && set({ user: { ...state.user, mustChangePassword: true } }))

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
