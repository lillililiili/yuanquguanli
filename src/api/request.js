// 调后端只走这里。接口清单见 docs/02 第三节。
import { ui } from '../bus'

const BASE = '/api/v1'
const TIMEOUT = 20_000
let csrfToken = null

/** 登录过期后，重新登录前别的请求都不发 */
let expired = false
export function setExpired(on) {
  expired = on
}

export function setCsrfToken(token) {
  csrfToken = token
}

/** 接口报错。message 是中文，可以直接显示；fields 是 {输入框: 提示} */
export class ApiError extends Error {
  constructor(message, { code = 0, http = 0, data = null, traceId = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.http = http
    this.data = data
    this.traceId = traceId
  }
  get fields() {
    return this.data?.fieldErrors || {}
  }
}

export const LOGIN_EXPIRED = 40101
export const MUST_CHANGE_PASSWORD = 40302

function query(params) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) {
    if (v == null || v === '') continue
    if (Array.isArray(v)) v.forEach((x) => q.append(k, x))
    else q.set(k, v)
  }
  const s = q.toString()
  return s ? '?' + s : ''
}

/** 重新登录后，这句还留在原来的表单里 */
const AGAIN = '登录过期，刚才没成功，请重试'

async function send(method, path, { params, body, form, key, signal, limit } = {}) {
  if (expired && path !== '/auth/login') throw new ApiError(AGAIN, { code: LOGIN_EXPIRED, http: 401 })
  const headers = { Accept: 'application/json' }
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken
  if (key) headers['Idempotency-Key'] = key
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const timeout = AbortSignal.timeout(limit || (form ? 120_000 : TIMEOUT))
  try {
    const res = await fetch(BASE + path + query(params), {
      method,
      headers,
      body: form || (body === undefined ? undefined : JSON.stringify(body)),
      credentials: 'same-origin',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    ui.emit('network', res.status !== 502 && res.status !== 504)
    return res
  } catch (e) {
    if (signal?.aborted) throw e // 页面自己取消的，不算出错
    if (!timeout.aborted) ui.emit('network', false)
    throw new ApiError(timeout.aborted ? '等太久没有响应，请重试' : '连不上服务器，请检查网络后重试')
  }
}

async function unwrap(res) {
  let json
  try {
    json = await res.json()
  } catch {
    throw new ApiError('服务器没有正常响应，请稍后重试', { http: res.status })
  }
  if (json.code === 0) return json.data
  const err = new ApiError(json.message || '系统出错，请重试', { ...json, http: res.status })
  if (err.code === LOGIN_EXPIRED) {
    err.message = AGAIN
    ui.emit('login-expired')
  }
  if (err.code === MUST_CHANGE_PASSWORD) ui.emit('must-change-password')
  throw err
}

const call = async (method, path, options) => unwrap(await send(method, path, options))

export const get = (path, params, signal) => call('GET', path, { params, signal })
export const put = (path, body) => call('PUT', path, { body })
export const del = (path) => call('DELETE', path)
/** key 是防重复编号，新增、派单、下发指令必须带，用 newKeeper() 生成 */
export const post = (path, body, key) => call('POST', path, { body, key })
export const postForm = (path, form) => call('POST', path, { form })

/** 边生成边收（SSE），收到一条就调一次 onEvent(名称, 数据)。开始前出错和普通接口一样报错；signal 用来中途取消 */
export async function postStream(path, body, onEvent, signal) {
  const res = await send('POST', path, { body, signal, limit: 240_000 })
  if (!res.headers.get('Content-Type')?.includes('event-stream')) return unwrap(res)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ''
  for (;;) {
    let part
    try {
      part = await reader.read()
    } catch (e) {
      if (signal?.aborted) throw e
      throw new ApiError('回答中断，请重试')
    }
    if (part.done) return
    const blocks = (rest + part.value).split('\n\n')
    rest = blocks.pop()
    for (const b of blocks) {
      const [, event, data] = /^event: (.*)\ndata: (.*)$/.exec(b) || []
      if (event) onEvent(event, JSON.parse(data))
    }
  }
}

/** 下载导出文件 */
export async function download(path, params) {
  const res = await send('GET', path, { params })
  if (!res.ok || res.headers.get('Content-Type')?.includes('json')) return unwrap(res)
  const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('Content-Disposition') || '')?.[1]
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await res.blob())
  a.download = name ? decodeURIComponent(name) : '导出.xlsx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/**
 * 防重复编号。同样的内容重试时编号不变，内容改了就换一个。
 * 用法：const keyFor = newKeeper(); post(path, body, keyFor(body))
 */
export function newKeeper() {
  let last = null
  let key = null
  return (body) => {
    const now = JSON.stringify(body)
    if (now !== last) {
      last = now
      key = randomId()
    }
    return key
  }
}

function randomId() {
  // randomUUID 只在 HTTPS 和本机可用，内网用 http 访问时要自己拼
  if (crypto.randomUUID) return crypto.randomUUID()
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
}
