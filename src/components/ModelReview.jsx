import { useEffect, useRef, useState } from 'react'
import { providers, question, useGateway, gatewayError } from '../data/modelGateway'
import { useStore } from '../store'
import Icon from './Icon'
import './ModelReview.css'

export default function ModelReview({ text, purpose }) {
  const { active, profiles } = useGateway()
  const inDemo = useStore(s => s.inDemo)
  const provider = providers.find(p => p.id === active)
  if (inDemo || !provider || !profiles[active].verified || !text?.trim()) return null
  const profile = profiles[active]
  return <Review key={JSON.stringify([active, profile.url, profile.model, text])}
    provider={provider} profile={profile} purpose={purpose} text={text}/>
}

function Review({ provider, profile, text, purpose }) {
  const [preview, show] = useState(false)
  const [response, setResponse] = useState('')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  const prompt = '请用简短中文' + (purpose === '研判' ? '说明异常、依据和需要人工核实的事项' : '汇总关键发现和下一步建议') +
    '。只根据以下资料作答，说明不确定之处，不推测实时状态，不下达操作指令。\n' + text
  const send = async () => {
    if (request.current) return
    const controller = request.current = new AbortController()
    wait(true)
    fail('')
    try {
      const reply = await question(provider.id, prompt, controller)
      if (!controller.signal.aborted) { setResponse(reply); show(false) }
    } catch (e) {
      if (request.current === controller) fail(gatewayError(e))
    } finally {
      if (request.current === controller) { request.current = null; wait(false) }
    }
  }
  return <div className="model-review">
    {response && <div role="status" className="review-result">
      <b><Icon name="Sparkles" size={15}/>大模型{purpose} · {provider.label} 生成</b>
      <div>{response}</div><small>仅供人工复核，不会更改事件或设备状态。</small>
    </div>}
    {!preview ? <button type="button" className="link" onClick={() => show(true)}>
      <Icon name="BrainCircuit" size={15}/>{response ? '再次' : '请 ' + provider.label + ' '}{purpose}
    </button> : <div className="review-preview">
      <b>核对发送内容 · {provider.label}</b>
      <small>{new URL(profile.url).host}　{profile.model}</small>
      <div className="review-text">{prompt}</div>
      {error && <div role="alert">{error}</div>}
      <div className="review-buttons">
        <button type="button" className="btn sm" onClick={() => {
          request.current?.abort(); request.current = null; wait(false); show(false); fail('')
        }}>取消</button>
        <button type="button" className="btn sm pri" disabled={busy} onClick={send}>
          {busy ? '等待回答…' : '确认发送'}
        </button>
      </div>
    </div>}
  </div>
}
