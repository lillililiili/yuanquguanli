// AI 助手：右上角打开，用文字提问，回答边生成边显示；对话存在后端
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { askAi, chatStatus, deleteChat, getChat, listChats, stopAi } from '../../api/ai'
import { go, toast } from '../../bus'
import { dateTime } from '../../format'
import { can, useSession } from '../../session'
import Icon from '../../components/Icon'
import { Confirm, Empty, ErrorBox, Loading } from '../../components/base'
import Daily from './Daily'
import './assistant.css'

export const meta = { order: 20, need: null }

const SUGGEST = [
  '今天园区整体运行情况怎么样？',
  '当前有哪些未处理的告警？',
  '今天用了多少电？',
  '今天光伏发了多少电，储能还剩多少？',
  '哪些设备不在线？',
  '今天停车和访客情况如何？',
]

export default function Assistant() {
  const { permissions } = useSession()
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState(null) // { ready, modelName }
  const [chat, setChat] = useState({ id: null, messages: [] })
  const [view, setView] = useState('chat') // chat 对话，history 历史对话
  const [daily, setDaily] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const opened = useRef(false)
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), []) // 退出登录时不再收

  const load = async (id) => {
    setLoading(true)
    setError(null)
    try {
      const s = await chatStatus()
      setStatus(s)
      const last = id || (await listChats({ pageSize: 1 })).items[0]?.id
      setChat(last ? await getChat(last) : { id: null, messages: [] })
      setView('chat')
      opened.current = true
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }
  const show = () => {
    setOpen(true)
    // 第一次打开时接着上次的对话；之后只重新看一眼模型配好没有
    if (!opened.current) load()
    else chatStatus().then(setStatus, () => {})
  }

  const ask = async (text) => {
    if (busy) return
    setBusy(true)
    const { signal } = (abort.current = new AbortController())
    const before = chat.messages
    const question = { id: 'q', role: 'user', content: text }
    const reply = { id: 'a', role: 'assistant', content: '', sources: [], pending: true }
    let id = chat.id
    const update = (next) => {
      Object.assign(reply, next)
      setChat({ id, messages: [...before, question, { ...reply }] })
    }
    update({})
    try {
      let finished = false
      await askAi({ sessionId: id, content: text }, (event, data) => {
        if (event === 'session') id = data.sessionId
        else if (event === 'delta') update({ content: reply.content + data.text })
        else if (event === 'sources') update({ sources: data })
        else if (event === 'done') {
          finished = true
          question.id = 'q' + data.messageId
          update({ id: data.messageId, pending: false })
        } else if (event === 'error') {
          finished = true
          update({ id: 'e' + Date.now(), pending: false, failed: data.message })
        }
      }, signal)
      if (!finished) update({ pending: false, failed: '回答中断，请重试' })
    } catch (e) {
      if (signal.aborted) return
      update({ pending: false, failed: e.message })
    } finally {
      if (reply.failed) question.id = 'q' + Date.now()
      setBusy(false)
    }
  }

  return (
    <>
      <button className="hbtn" title="AI 助手" onClick={() => (open ? setOpen(false) : show())}>
        <Icon name="Sparkles" size={19} />
      </button>
      {/* 挂到页面最外层，不然会带上页头的白字 */}
      {open && createPortal(
        <aside className="drawer assistant" role="dialog" aria-label="园区 AI 助手">
          <header>
            <Icon name="Sparkles" size={20} color="#0a8f80" />
            <b>园区 AI 助手</b>
            <span className="grow" />
            {can(permissions, 'home:view') && <button className="btn sm ghost" onClick={() => setDaily(true)}>日报</button>}
            <button className="btn sm ghost" disabled={busy} onClick={() => setView(view === 'chat' ? 'history' : 'chat')}>
              {view === 'chat' ? '历史对话' : '返回对话'}
            </button>
            <button className="btn sm ghost" disabled={busy || !chat.messages.length} onClick={() => {
              setChat({ id: null, messages: [] })
              setView('chat')
            }}>新对话</button>
            <button className="icon" aria-label="关闭 AI 助手" onClick={() => setOpen(false)}><Icon name="X" size={18} /></button>
          </header>
          {error ? <ErrorBox error={error} onRetry={() => load()} /> : loading || !status ? <Loading on><div style={{ height: 200 }} /></Loading>
            : view === 'history' ? (
              <History current={chat.id} onPick={load} onDeleted={(id) => id === chat.id && setChat({ id: null, messages: [] })} />
            ) : (
              <Chat chat={chat} status={status} busy={busy} onAsk={ask} onStop={() => stopAi().catch((e) => toast(e.message))} canConfig={can(permissions, 'system:manage')}
                onGo={(path) => { setOpen(false); go(path) }} />
            )}
        </aside>, document.body)}
      {daily && createPortal(<Daily canExport={can(permissions, 'data:export')} onClose={() => setDaily(false)}
        onGo={(path) => { setDaily(false); setOpen(false); go(path) }} />, document.body)}
    </>
  )
}

function Chat({ chat, status, busy, onAsk, onStop, canConfig, onGo }) {
  const [q, setQ] = useState('')
  const box = useRef(null)
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [chat])
  const send = (e) => {
    e.preventDefault()
    if (!q.trim() || busy || !status.ready) return
    onAsk(q.trim())
    setQ('')
  }
  return (
    <>
      <div className="talk scroll" ref={box}>
        {!chat.messages.length && (
          <div className="hello">
            <i><Icon name="Sparkles" size={32} /></i>
            <strong>您好，我是园区 AI 助手</strong>
            {status.ready ? SUGGEST.map((x) => (
              <button key={x} className="btn" onClick={() => onAsk(x)}>
                <Icon name="MessageSquare" size={14} color="#0a8f80" />{x}
              </button>
            )) : (
              <div className="unset">
                还没有配置模型
                {canConfig && <button className="btn pri" onClick={() => onGo('#/system/models')}>去配置</button>}
              </div>
            )}
          </div>
        )}
        {chat.messages.map((m) => m.role === 'user' ? <div key={m.id} className="mine">{m.content}</div> : (
          <article key={m.id} className="reply" aria-busy={!!m.pending}>
            {m.content && <div className="words">{m.content}</div>}
            {m.pending && !m.content && <span className="muted">正在查数据…</span>}
            {m.failed && <div className="form-error" role="alert">{m.failed}</div>}
            {m.sources?.map((s) => (
              <button key={s.title} className="source" onClick={() => onGo(s.path)}>
                <span>{s.title}</span>
                <small>{s.dataAt ? dateTime(s.dataAt).slice(0, 16) : '时间未知'}</small>
                <Icon name="ChevronRight" size={14} />
              </button>
            ))}
          </article>
        ))}
      </div>
      <form className="ask" onSubmit={send}>
        <input value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} disabled={!status.ready} aria-label="问题"
          placeholder={status.ready ? '请输入问题，如研发中心有哪些告警？' : '配置模型后可以提问'} />
        {busy ? <button key="stop" type="button" className="btn" onClick={onStop}>停止</button>
          : <button key="send" className="btn pri" aria-label="发送" disabled={!q.trim() || !status.ready}><Icon name="Send" size={15} /></button>}
      </form>
    </>
  )
}

const SIZE = 20

function History({ current, onPick, onDeleted }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [size, setSize] = useState(SIZE)
  const load = () => {
    setError(null)
    listChats({ pageSize: size }).then(setState, setError)
  }
  useEffect(load, [size])
  if (error) return <ErrorBox error={error} onRetry={load} />
  if (!state) return <Loading on><div style={{ height: 200 }} /></Loading>
  return (
    <div className="talk scroll">
      {!state.total && <Empty text="还没有对话" />}
      {state.items.map((s) => (
        <div key={s.id} className={'past' + (s.id === current ? ' on' : '')}>
          <button onClick={() => onPick(s.id)}>
            <b>{s.title}</b>
            <small>{dateTime(s.updatedAt).slice(0, 16)}</small>
          </button>
          <button className="icon" aria-label={'删除对话 ' + s.title} onClick={() => setRemoving(s)}><Icon name="Trash2" size={15} /></button>
        </div>
      ))}
      {state.total > state.items.length && size < 100 && <button className="btn" onClick={() => setSize(size + SIZE)}>更多</button>}
      {removing && (
        <Confirm title="删除对话" okText="删除" danger onClose={() => setRemoving(null)} onOk={async () => {
          await deleteChat(removing.id)
          onDeleted(removing.id)
          setRemoving(null)
          toast('已删除', 'success')
          load()
        }}>删除后找不回来：{removing.title}</Confirm>
      )}
    </div>
  )
}
