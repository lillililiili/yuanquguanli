import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { providers, useGateway, activate, saveProfile, testProfile, question, gatewayError } from '../data/modelGateway'
import './LocalModels.css'

export function profileStatus(profile, enabled) {
  if (enabled) return '已启用'
  if (!profile.url) return '未配置'
  if (profile.auth === 'bearer' && !profile.secret) return '待填密钥'
  return profile.verified ? '测试通过' : '待测试'
}

function Profile({ provider, saved, enabled }) {
  const [draft, set] = useState(saved)
  const [result, show] = useState(null)
  const [busy, wait] = useState(false)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  const dirty = ['url', 'model', 'auth', 'secret'].some(k => saved[k] !== draft[k])
  const field = key => ({
    value: draft[key], disabled: busy,
    onChange: e => {
      show(null)
      set({ ...draft, [key]: e.target.value, ...(key === 'auth' || key === 'url' ? { secret: '' } : {}) })
    },
  })
  const save = () => {
    try {
      saveProfile(provider.id, draft)
      set({ ...draft, url: draft.url.trim(), model: draft.model.trim(), secret: draft.secret.trim() })
      show({ text: '配置已保存。测试仅发送“请只回复连接正常”这一条固定消息。' })
    } catch (e) { show({ error: true, text: gatewayError(e) }) }
  }
  const test = async () => {
    const controller = request.current = new AbortController()
    wait(true)
    show({ text: '正在测试接口…' })
    try {
      await testProfile(provider.id, controller)
      show({ text: '连接测试通过，模型已返回有效回答。' })
    } catch (e) { show({ error: true, text: gatewayError(e) }) }
    finally { wait(false); request.current = null }
  }
  return <div className="lm-form">
    <div className="lm-fields">
      <label>内网 API 地址<input {...field('url')} maxLength={300} autoComplete="off" placeholder="https://gateway.internal/v1" /></label>
      <label>模型标识<input {...field('model')} maxLength={150} autoComplete="off" placeholder="填写服务端的模型名称或部署 ID" /></label>
      <label>鉴权方式<select {...field('auth')}>
        <option value="bearer">API Key（Bearer）</option><option value="none">无需密钥</option>
      </select></label>
      {draft.auth === 'bearer' ? <label>API Key <span>仅保留在当前页面内存</span>
        <input type="password" autoComplete="new-password" maxLength={2048} {...field('secret')} placeholder="刷新或退出后需重新输入"/>
      </label> : <div className="lm-notice">请确认网关已经配置了内网访问控制。</div>}
    </div>
    <div className="lm-tip">
      {provider.id === 'guangming' ? '光明大模型需由单位提供兼容网关。' : '使用单位本地部署的 ' + provider.label + ' 服务。'}
      支持 OpenAI 兼容接口，可填 /v1 基础地址或完整的 /chat/completions 地址。
    </div>
    <div className="lm-actions">
      <span className={result?.error ? 'lm-error' : result ? 'lm-success' : ''} role="status">
        {result?.text || (dirty ? '有未保存的修改，保存后需重新测试。' : enabled ? '在助手中切换到本模型即可提问。' : '测试仅发送固定问候，不附带园区数据。')}
      </span>
      <button className="btn" disabled={busy} onClick={save}>保存配置</button>
      <button className="btn" disabled={busy || dirty || !saved.url} title="保存后发送固定消息测试" onClick={test}>
        <Icon name="Cable" size={15}/>测试连接
      </button>
      <button className={'btn' + (enabled ? '' : ' pri')} disabled={busy || (!enabled && (dirty || !saved.verified))}
        onClick={() => { activate(enabled ? null : provider.id); show(null) }}>{enabled ? '停用模型' : '启用模型'}</button>
    </div>
  </div>
}

export default function LocalModels({ provider }) {
  const { profiles, active } = useGateway()
  const [selected, choose] = useState(providers.some(p => p.id === provider) ? provider : active || 'qwen')
  return <section className="lm-config" aria-label="AI 模型 API 设置">
    <div className="lm-head">
      <Icon name="BrainCircuit" size={20}/><b>AI 模型 API 设置</b>
      <span>内网服务</span>
      <small>配置保存在本机，刷新或退出后需重新测试并启用。</small>
    </div>
    <div className="lm-layout">
      <div className="lm-providers">{providers.map(p =>
        <button type="button" key={p.id} aria-pressed={selected === p.id} onClick={() => choose(p.id)}>
          <Icon name={p.icon} size={19}/><span><b>{p.name}</b><small>{p.kind}</small></span>
          <em className={profiles[p.id].verified ? 'lm-success' : ''}>{profileStatus(profiles[p.id], active === p.id)}</em>
        </button>)}</div>
      <Profile key={selected} provider={providers.find(p => p.id === selected)} saved={profiles[selected]} enabled={active === selected} />
    </div>
  </section>
}

export function GatewayQuestion({ provider, generation }) {
  const [q, setQ] = useState('')
  const [messages, setMessages] = useState([])
  const [busy, wait] = useState(false)
  const scroller = useRef(null)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => { scroller.current.scrollTop = scroller.current.scrollHeight }, [messages, busy])
  const send = async () => {
    const prompt = q.trim()
    if (!prompt || request.current) return
    const controller = request.current = new AbortController()
    setMessages(chat => [...chat, { text: prompt, from: 'user' }])
    wait(true)
    setQ('')
    try {
      const text = await question(provider.id, prompt, controller)
      setMessages(chat => [...chat, { text, from: 'agent' }])
    } catch (e) {
      setMessages(chat => [...chat, { text: gatewayError(e), from: 'error' }])
    } finally { wait(false); request.current = null }
  }
  return <div className="lm-chat">
    <div className="lm-notice"><Icon name="ShieldCheck" size={17}/><span>每次仅发送当前输入，历史消息与业务数据不会自动附带。请勿输入敏感信息。</span></div>
    <div ref={scroller} className="lm-messages" aria-live="polite">
      {!messages.length && <div className="lm-start"><Icon name={provider.icon} size={35}/><b>{provider.name}</b><span>{generation.model}</span><small>{new URL(generation.url).host}</small></div>}
      {messages.map((m, i) => <div key={i} className={'lm-msg lm-' + m.from}>{m.text}</div>)}
      {busy && <span>正在等待模型回答…</span>}
    </div>
    <div className="lm-compose">
      <input placeholder={'向 ' + provider.label + ' 提问'} value={q} onChange={e => setQ(e.target.value)} maxLength={4000}
        onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && send()} />
      <button className="btn pri" aria-label="发送" disabled={!q.trim() || busy} onClick={send}><Icon name="Send" size={15}/></button>
    </div>
  </div>
}
