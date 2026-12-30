import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { Card, ErrorBox, Loading, StatusTag, usePolling, useSubmit } from '../../components/base'
import { downloadPackage, getEvent } from '../../api/event'
import { subscribe } from '../../api/push'
import { toast } from '../../bus'
import { dateTime } from '../../format'
import { can, useSession } from '../../session'
import ActionPanel from './ActionPanel'
import Analysis from './Analysis'
import { CategoryIcon, LevelTag, Photos, placeOf } from './parts'

// 7 步，每步认处理过程里的哪些动作
const STEPS = [
  ['发现', ['发现']], ['研判', ['研判']], ['通知', ['通知']], ['派单', ['派单']],
  ['处置', ['提交结果']], ['复核', ['复核通过']], ['归档', ['归档', '误报归档']],
]
const CURRENT = {
  PENDING_ANALYSIS: 1, PENDING_NOTIFY: 2, PENDING_DISPATCH: 3, PENDING_ACCEPT: 4, EN_ROUTE: 4, HANDLING: 4,
  PENDING_REVIEW: 5, PENDING_ARCHIVE: 6, ARCHIVED: 7,
}
const CHANGED_BY_OTHERS = [40901, 40902]

/** 一个事件的全部内容和操作。onChanged 在这里改了事件后调 */
export default function EventDetail({ id, onChanged }) {
  const [e, setEvent] = useState(null)
  const [error, setError] = useState(null)
  const [newer, setNewer] = useState(null) // 正在填的时候别人改了，先不换页面
  const typing = useRef(false)
  const shown = useRef(null)
  const latest = useRef(0)
  const show = useCallback((d) => {
    typing.current = false
    shown.current = d
    setNewer(null)
    setEvent(d)
  }, [])
  const load = useCallback(() => {
    const mine = ++latest.current
    getEvent(id).then(
      (d) => {
        if (mine !== latest.current) return
        setError(null)
        if (typing.current && d.version !== shown.current.version) setNewer(d)
        else {
          shown.current = d
          setEvent(d)
        }
      },
      (err) => mine === latest.current && setError(err),
    )
  }, [id])
  useEffect(() => {
    load()
    const stop = subscribe('event', (m) => m.id === id && load(), load)
    return () => {
      latest.current++
      stop()
    }
  }, [id, load])

  // 现在的读数要跟着变
  usePolling(async () => {
    if (shown.current && shown.current.status !== 'ARCHIVED') load()
  }, 60_000)

  /** 提交后用返回的内容更新页面。别人先改了，就提示并取最新的 */
  const act = async (request) => {
    try {
      const d = await request()
      latest.current++
      show(d)
      onChanged?.()
    } catch (err) {
      if (!CHANGED_BY_OTHERS.includes(err.code)) throw err
      toast(err.message, 'alarm')
      load()
      onChanged?.()
    }
  }

  // 已经有内容时，取不到最新的也不换页面，不然正在填的会丢。没权限、没这条的除外
  if (error && (!e || [403, 404].includes(error.http))) return <Card title="事件详情"><ErrorBox error={error} onRetry={load} /></Card>
  if (!e) return <Card title="事件详情"><Loading on style={{ minHeight: 200 }} /></Card>
  return (
    <div className="ev-detail" onInput={() => { typing.current = true }}>
      {newer && (
        <div className="ev-still" role="alert">
          <Icon name="TriangleAlert" size={16} />
          <span className="grow">{whoChanged(newer)}，现在是“{newer.statusText}”。您填的还没提交，要用请先复制。</span>
          <button className="btn" onClick={() => show(newer)}>看最新的</button>
        </div>
      )}
      <div className="card ev-head">
        <div className="row" style={{ gap: 12 }}>
          <CategoryIcon code={e.category} size={22} className="ev-head-icon" />
          <div className="grow">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <h2>{e.title}</h2>
              <StatusTag code={e.status} text={e.statusText} />
              <LevelTag e={e} />
              <span className="tag gray">{e.categoryText}</span>
              <span className="muted num">{e.eventNo}</span>
            </div>
            <div className="row muted ev-facts">
              {placeOf(e) && <span><Icon name="MapPin" size={13} />{placeOf(e)}<TwinLink e={e} /></span>}
              {e.deviceName && <span><Icon name="Cpu" size={13} />{e.deviceName}（{e.assetNo}）</span>}
              <span><Icon name="Clock" size={13} />{dateTime(e.occurredAt)}</span>
              <span>{e.sourceText}{e.signalCount > 1 && ` · ${e.signalCount} 次告警`}</span>
            </div>
          </div>
          {e.status === 'ARCHIVED' && <Package id={id} />}
        </div>
        <Steps e={e} />
      </div>
      <div className="ev-work">
        <Analysis key={e.id + e.status} e={e} act={act} />
        <div className="ev-side">
          {e.linkages.length > 0 && <Linkages items={e.linkages} />}
          <div className="card ev-action"><ActionPanel key={e.id + e.status} e={e} act={act} /></div>
        </div>
      </div>
      <Records e={e} />
    </div>
  )
}

/** 谁做了什么，例：赵敏已归档 */
function whoChanged(e) {
  const t = e.timelines.at(-1)
  return t ? `${t.operatorName || '系统'}刚做了“${t.action}”` : '内容有变化'
}

/** 去数字孪生看现场：设备读数和同房间的摄像机都在那里 */
function TwinLink({ e }) {
  const { permissions } = useSession()
  if (!e.buildingId || !can(permissions, 'twin:view')) return null
  const path = [e.buildingId, e.floorId, e.floorId && e.deviceId].filter(Boolean)
  return <a href={'#/twin/' + path.join('/')}>看现场</a>
}

/** 下载处置记录和现场照片 */
function Package({ id }) {
  const { permissions } = useSession()
  const { busy, error, submit } = useSubmit(() => downloadPackage(id))
  useEffect(() => {
    if (error) toast(error.message, 'alarm')
  }, [error])
  if (!can(permissions, 'data:export')) return null
  return <button className="btn" disabled={busy} onClick={submit}><Icon name="Download" size={15} />{busy ? '打包中…' : '下载归档包'}</button>
}

function Steps({ e }) {
  const now = CURRENT[e.status]
  return (
    <div className="steps">
      {STEPS.map(([name, actions], i) => {
        const hit = e.timelines.findLast((t) => actions.includes(t.action))
        const done = i < now && !!hit // 误报归档会跳过中间几步
        return (
          <div key={name} className={'st ' + (done ? 'done' : i === now ? 'cur' : '')}>
            <div className="c">{done ? <Icon name="Check" size={16} /> : i + 1}</div>
            <div className="n">{name}</div>
            <div className="tm">{done ? dateTime(hit.happenedAt).slice(5) : ' '}</div>
          </div>
        )
      })}
    </div>
  )
}

function Linkages({ items }) {
  return (
    <div className="card ev-links">
      <div className="ev-heading"><Icon name="Network" size={18} />联动</div>
      {items.map((l) => (
        <div key={l.action} className="ev-task">
          <div className="grow">
            <div className="ev-task-name">{l.action}</div>
            {(l.targetName || l.executedAt || l.failReason) && (
              <div className="ev-info">{[l.targetName, l.executedAt && dateTime(l.executedAt), l.failReason].filter(Boolean).join(' · ')}</div>
            )}
          </div>
          <StatusTag code={l.status} text={l.statusText} />
        </div>
      ))}
    </div>
  )
}

function Records({ e }) {
  return (
    <div className="card ev-history">
      <div className="ev-heading"><Icon name="History" size={18} />处理过程</div>
      <ol className="ev-records">
        {e.timelines.map((t, i) => (
          <li key={i}>
            <div>
              <b className="num">{dateTime(t.happenedAt)}</b>
              <span className="tag green">{t.action}</span>
              <span>{t.operatorName}</span>
            </div>
            {t.content && <p>{t.content}</p>}
          </li>
        ))}
      </ol>
      {!e.allowedActions.includes('REVIEW') && <Photos files={e.files} logs={e.timelines} />}{/* 复核时照片在右边“复核”里 */}
    </div>
  )
}
