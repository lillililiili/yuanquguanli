// P10 智慧安防。地址 #/security/records 识别记录，#/security/perimeter 周界，#/security/camera/编号 看一台摄像机，刷新后还在。
import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribe } from '../../api/push'
import {
  listAlgorithms, listBuildings, listCameras, listRecognitions, listZones, securitySummary, updateAlgorithm,
} from '../../api/security'
import { go, toast } from '../../bus'
import Icon from '../../components/Icon'
import { Bar, Card, DetailModal, Empty, Switch, usePolling } from '../../components/base'
import { dateTime, num } from '../../format'
import { can, useSession } from '../../session'
import { Loaded, today, useData } from '../access/shared'
import { AlgorithmModal } from './algorithm'
import { CameraModal, Tile } from './camera'
import { RecordModal, RecordsModal, Result, percent } from './records'
import './security.css'

export const meta = { page: 'security', tab: 'overview', name: '智慧安防', order: 10, need: 'security:view' }

const WALL = 9

/** 每 10 秒刷新，来了新事件马上刷新，切到后台就停 */
function useTurn() {
  const [turn, setTurn] = useState(0)
  const next = useCallback(() => setTurn((n) => n + 1), [])
  const first = useRef(true)
  usePolling(async () => {
    if (!first.current) next()
    first.current = false
  }, 10_000)
  useEffect(() => {
    let timer = null
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => document.hidden || next(), 500)
    }
    const stop = subscribe('event', later, later)
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [next])
  return [turn, next]
}

export default function Security({ params }) {
  const [turn, refresh] = useTurn()
  const [record, setRecord] = useState(null)
  const close = () => go('#/security')
  const [view, id] = params
  useEffect(() => {
    if (view === 'camera') setRecord(null)
  }, [view, id])
  return (
    <div className="page sec-page">
      <Summary turn={turn} />
      <div className="sec-main">
        <Wall turn={turn} />
        <div className="sec-side">
          <Algorithms turn={turn} onChanged={refresh} />
          <Latest turn={turn} onPick={setRecord} />
        </div>
      </div>
      {view === 'records' && <RecordsModal turn={turn} onPick={setRecord} onClose={close} />}
      {view === 'perimeter' && <Perimeter turn={turn} onClose={close} />}
      {view === 'camera' && id && <CameraModal key={id} id={id} onClose={close} />}
      {record && <RecordModal key={record.id} record={record} onChanged={refresh} onClose={() => setRecord(null)} />}
    </div>
  )
}

function Summary({ turn }) {
  const { permissions } = useSession()
  const sum = useData(securitySummary, [turn])
  const d = sum.data || {}
  const items = [
    ['Video', '#a48bff,#6b5ce7', '摄像机', d.cameraCount, '台', d.cameraOnlineCount != null && `在线 ${num(d.cameraOnlineCount)}`],
    ['ScanEye', '#6aa8ff,#3c6fe8', '启用的识别算法', d.algorithmEnabledCount, '类', d.algorithmCount != null && `共 ${num(d.algorithmCount)} 类`],
    ['ShieldAlert', '#ff8a7a,#e5484d', '今日安防告警', d.todayEventCount, '起', d.todayOpenEventCount != null && `待处理 ${num(d.todayOpenEventCount)}`,
      can(permissions, 'event:view') && (() => go('#/events/pending?category=SECURITY&day=' + today()))],
    ['Fence', '#3fd3c0,#0a8f80', '周界防区', d.zoneCount, '个', d.zoneArmedCount != null && `已布防 ${num(d.zoneArmedCount)}`, () => go('#/security/perimeter')],
    ['Footprints', '#ffc96b,#f59e0b', '今日识别记录', d.todayRecognitionCount, '条', null, () => go('#/security/records?date=' + today())],
  ]
  if (sum.error) return <Card><Loaded from={sum} /></Card>
  return (
    <div className="kpis sec-kpis">
      {items.map(([icon, colors, label, value, unit, sub, onClick]) => (
        <button key={label} type="button" className="card kpi sec-kpi" disabled={!onClick} onClick={onClick || undefined}>
          <div className="ic" style={{ background: `linear-gradient(135deg,${colors})` }}><Icon name={icon} size={27} /></div>
          <div className="grow">
            <div className="lb">{label}</div>
            <div className="v num">{num(value)}<small>{unit}</small></div>
            <div className="s">{sub || '\u00a0'}</div>
          </div>
        </button>
      ))}
    </div>
  )
}

function Wall({ turn }) {
  const [page, setPage] = useState(1)
  const [buildingId, setBuilding] = useState('')
  const buildings = useData(listBuildings, [])
  const list = useData((signal) => listCameras({ page, pageSize: WALL, buildingId }, signal), [turn, page, buildingId])
  const pages = Math.ceil((list.data?.total || 0) / WALL)
  return (
    <Card title="AI 视频墙" className="sec-wall" right={
      <>
        {pages > 1 && (
          <span className="row sec-turn">
            <button className="btn sm" aria-label="上一页" disabled={page <= 1} onClick={() => setPage(page - 1)}><Icon name="ChevronLeft" size={14} /></button>
            <span className="num">{page} / {pages}</span>
            <button className="btn sm" aria-label="下一页" disabled={page >= pages} onClick={() => setPage(page + 1)}><Icon name="ChevronRight" size={14} /></button>
          </span>
        )}
        <select className="inp" aria-label="楼栋" value={buildingId} onChange={(e) => {
          setBuilding(e.target.value)
          setPage(1)
        }}>
          <option value="">全部楼栋</option>
          {buildings.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <button className="btn sm" onClick={() => go('#/security/perimeter')}><Icon name="Fence" size={13} />周界巡查</button>
      </>
    }>
      <Loaded from={list}>
        {(d) => (d.items.length ? <div className="sec-grid">{d.items.map((c) => <Tile key={c.id} camera={c} />)}</div> : <Empty text="没有摄像机" />)}
      </Loaded>
    </Card>
  )
}

function Algorithms({ turn, onChanged }) {
  const { permissions } = useSession()
  const manage = can(permissions, 'system:manage')
  const list = useData(listAlgorithms, [turn])
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(null)
  const flip = async (a, enabled) => {
    if (busy) return
    setBusy(a.id)
    try {
      await updateAlgorithm(a.id, { enabled, thresholdPct: a.thresholdPct })
      toast(`${a.name}已${enabled ? '启用' : '停用'}`, 'success')
    } catch (e) {
      toast(e.message, 'alarm')
    }
    setBusy(null)
    onChanged()
  }
  return (
    <Card title="AI 算法仓" className="sec-algos" right={<span className="muted">准确率</span>}>
      <Loaded from={list}>
        {(all) => all.length ? all.map((a) => (
          <div key={a.id} className={'sec-algo' + (a.enabled ? '' : ' off')}>
            <div className="row">
              <b className="grow">{a.name}</b>
              <span className="num sec-rate">{percent(a.accuracyPct)}</span>
              {manage ? <Switch on={a.enabled} onChange={(v) => flip(a, v)} /> : <span className={'tag ' + (a.enabled ? 'green' : 'gray')}>{a.enabled ? '启用' : '停用'}</span>}
            </div>
            <div className="row muted">
              <span>{a.cameraIds.length} 台摄像机 · 复核 {num(a.sampleCount)} 条{a.sampleCount > 0 && a.accuracyPct == null && '，太少先不算'}</span>
              <span className="grow">{a.accuracyPct != null && <Bar v={a.accuracyPct} />}</span>
              {manage && <button className="link" onClick={() => setEditing(a)}>设置</button>}
            </div>
          </div>
        )) : <Empty text="没有识别算法" />}
      </Loaded>
      {editing && <AlgorithmModal algorithm={editing} onClose={() => setEditing(null)} onSaved={() => {
        setEditing(null)
        onChanged()
      }} />}
    </Card>
  )
}

/** 今天的写几点，以前的写哪天 */
const when = (v) => (dateTime(v).slice(0, 10) === today() ? dateTime(v).slice(11) : dateTime(v).slice(5, 10))

function Latest({ turn, onPick }) {
  const list = useData((signal) => listRecognitions({ pageSize: 20 }, signal), [turn])
  return (
    <Card title="最新识别记录" className="sec-latest" right={
      <button className="link" onClick={() => go('#/security/records')}>查看全部 <Icon name="ChevronRight" size={14} /></button>
    }>
      <Loaded from={list}>
        {(d) => d.items.length ? d.items.map((r) => (
          <button type="button" key={r.id} className="sec-row" onClick={() => onPick(r)}>
            <span className="num muted">{when(r.capturedAt)}</span>
            <span><Result r={r} /></span>
            <span className="muted">{r.cameraName}</span>
          </button>
        )) : <Empty text="还没有识别记录" />}
      </Loaded>
    </Card>
  )
}

const ZONE_TONE = { NORMAL: 'green', ALARM: 'red', OFFLINE: 'orange', REPAIRING: 'orange', NOT_CONNECTED: 'gray' }

function Perimeter({ turn, onClose }) {
  const { permissions } = useSession()
  const zones = useData(listZones, [turn])
  return (
    <DetailModal title="周界巡查" icon="Fence" onClose={onClose}>
      <Loaded from={zones}>
        {(all) => all.length ? (
          <table className="tbl">
            <thead><tr><th>防区</th><th>名称</th><th>布防</th><th>状态</th><th>报警时间</th><th>摄像机</th><th>事件</th></tr></thead>
            <tbody>
              {all.map((z) => (
                <tr key={z.id}>
                  <td className="num">{z.code}</td>
                  <td>{z.name}</td>
                  <td>{z.armed ? '已布防' : '已撤防'}</td>
                  <td><span className={'tag ' + ZONE_TONE[z.status]}>{z.statusText}</span></td>
                  <td className="num">{dateTime(z.alarmAt)}</td>
                  <td>{z.cameraId ? <button className="link" onClick={() => go('#/security/camera/' + z.cameraId)}>{z.cameraName}</button> : '—'}</td>
                  <td>{z.openEventId && can(permissions, 'event:view')
                    ? <button className="link" onClick={() => go('#/events/pending/' + z.openEventId)}>查看</button> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty text="没有周界防区" />}
      </Loaded>
    </DetailModal>
  )
}
