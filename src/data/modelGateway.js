import { useSyncExternalStore } from 'react'

export const providers = [
  { id: 'qwen', name: 'Qwen · 通义千问', label: 'Qwen', kind: '本地部署', icon: 'Cpu' },
  { id: 'deepseek', name: 'DeepSeek', label: 'DeepSeek', kind: '本地部署', icon: 'Network' },
  { id: 'guangming', name: '光明大模型', label: '光明大模型', kind: '内网兼容网关', icon: 'Zap' },
]
const storage = 'park-model-profiles-v1'
const changed = new Set()
const pending = new Set()
const safeFields = ({ url, model, auth }) => ({
  url: String(url || '').trim(), model: String(model || '').trim(), auth: auth === 'none' ? 'none' : 'bearer',
})
function load() {
  let saved = {}
  try { saved = JSON.parse(localStorage.getItem(storage)) || {} } catch {}
  const profiles = {}
  for (const { id } of providers) profiles[id] = { ...safeFields(saved[id] || {}), secret: '', verified: false }
  return { profiles, active: null }
}
let current = load()
function update(next) {
  current = next
  changed.forEach(fn => fn())
}
function subscribe(fn) {
  changed.add(fn)
  return () => changed.delete(fn)
}
export const useGateway = () => useSyncExternalStore(subscribe, () => current)
window.addEventListener('pagehide', () => {
  pending.forEach(c => c.abort())
  update(load())
})

export class GatewayError extends Error {}
export function gatewayError(e) {
  return e instanceof GatewayError ? e.message : '连接失败。请检查内网、证书、跨域许可和网关地址，接口不能重定向。'
}

function endpoint(profile) {
  const { url, model, auth } = safeFields(profile)
  if (!url || !model) throw new GatewayError('请填写内网地址和模型标识。')
  if (/\s|[?#\\]/.test(url) || !/^https?:\/\//i.test(url)) throw new GatewayError('请填写完整的 HTTP 或 HTTPS 地址，不要携带查询参数。')
  let target
  try { target = new URL(url) } catch { throw new GatewayError('地址格式不正确，请核对协议、主机和端口。') }
  if (target.username || target.password || !/^\/[a-zA-Z0-9._/-]*$/.test(target.pathname))
    throw new GatewayError('网关地址不能包含账号、密码、密钥或额外参数。')
  if (/[\s?#&]/.test(model) || /sk-[a-z0-9_-]{10,}/i.test(url + ' ' + model) ||
      (profile.secret?.length >= 6 && (model.includes(profile.secret) || url.includes(profile.secret))))
    throw new GatewayError('请核对模型标识和地址，密钥只能填写在 API Key 栏。')
  const h = target.hostname
  const loop = h === 'localhost' || h === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(h)
  const local = /^(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(h) ||
    /\.(internal|local|lan|corp|intra|intranet)$/.test(h) || /^\[f[cd][\da-f]{2}:/.test(h)
  if (!loop && !local) throw new GatewayError('仅允许本机、私有 IP 或内网域名（如 .internal、.lan）。')
  if (!loop && target.protocol === 'http:' && (auth === 'bearer' || location.protocol === 'https:'))
    throw new GatewayError('此连接需要 HTTPS，请使用内网加密网关。')
  const base = target.pathname.replace(/\/+$/, '')
  target.pathname = base.endsWith('/chat/completions') ? base : (base || '/v1') + '/chat/completions'
  return target.href
}

function replace(id, profile, active = current.active) {
  update({ profiles: { ...current.profiles, [id]: profile }, active })
}
export function saveProfile(id, draft) {
  endpoint(draft)
  const cfg = safeFields(draft)
  const profiles = Object.fromEntries(providers.map(p => [p.id, p.id === id ? cfg : safeFields(current.profiles[p.id])]))
  try { localStorage.setItem(storage, JSON.stringify(profiles)) }
  catch { throw new GatewayError('本机无法保存设置，请检查浏览器存储权限。') }
  replace(id, { ...cfg, secret: cfg.auth === 'none' ? '' : draft.secret.trim(), verified: false },
    current.active === id ? null : current.active)
}
export function activate(id) {
  if (id && !current.profiles[id]?.verified) throw new GatewayError('请先成功测试当前配置。')
  update({ ...current, active: id })
}

// 仅发送本次提问或经用户预览确认的摘要，不附带历史、Cookie 或页面地址。
async function complete(profile, prompt, controller, test = false) {
  const url = endpoint(profile)
  const headers = { 'Content-Type': 'application/json' }
  if (profile.auth === 'bearer') {
    if (!/^[\x21-\x7e]+$/.test(profile.secret)) throw new GatewayError('请填写有效的 API Key 后再保存并测试。')
    headers.Authorization = 'Bearer ' + profile.secret
  }
  pending.add(controller)
  let expired = false
  const timer = setTimeout(() => { expired = true; controller.abort() }, test ? 15000 : 60000)
  try {
    const result = await fetch(url, {
      method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
      referrerPolicy: 'no-referrer', signal: controller.signal, headers,
      body: JSON.stringify({ model: profile.model, messages: [{ role: 'user', content: prompt }], stream: false }),
    })
    if (!result.ok) {
      if ([401, 403].includes(result.status)) throw new GatewayError('鉴权失败，请检查 API Key 和模型访问权限。')
      if (result.status === 404) throw new GatewayError('未找到接口或模型，请核对网关路径及模型标识。')
      throw new GatewayError('请求失败，网关返回 HTTP ' + result.status + '。')
    }
    const data = await result.json().catch(() => null)
    const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) throw new GatewayError('缺少有效回答，请确认网关兼容 Chat Completions 格式。')
    return content.trim()
  } catch (e) {
    if (expired) throw new GatewayError('请求超时，请检查模型服务或稍后重试。')
    throw e
  } finally {
    pending.delete(controller)
    clearTimeout(timer)
  }
}

export async function testProfile(id, controller) {
  const profile = current.profiles[id]
  let ok = false
  try {
    await complete(profile, '请只回复“连接正常”。', controller, true)
    ok = true
  } finally {
    if (current.profiles[id] === profile)
      replace(id, { ...profile, verified: ok }, !ok && current.active === id ? null : current.active)
  }
}
// 本次打开页面期间的成功业务请求。连接测试、失败、切换部署前的调用分开处理。
const totals = new Map()
const statsKey = (id, profile) => JSON.stringify([id, profile.url, profile.model])
export const successfulCalls = (id, profile) => totals.get(statsKey(id, profile)) || 0
export async function question(id, text, controller) {
  if (!id || current.active !== id || !current.profiles[id]?.verified) throw new GatewayError('该模型尚未启用。')
  const profile = current.profiles[id]
  const answer = await complete(profile, text, controller)
  const key = statsKey(id, profile)
  totals.set(key, (totals.get(key) || 0) + 1)
  update({ ...current })
  return answer
}
