import { useEffect, useMemo, useState } from 'react'
import Icon from '../../components/Icon'
import { Card, Empty, ErrorBox, Loading, StatusTag, usePolling } from '../../components/base'
import { latest } from '../../api/iot'
import { listEvents } from '../../api/event'
import { orderTeam } from '../../api/work'
import { go, toast } from '../../bus'
import { dateTime } from '../../format'
import { can, useSession } from '../../session'
import { useLoad } from '../power/useLoad'
import CreateOrder from './CreateOrder'
import Trend from './Trend'
import { iconOf } from './icons'
import { isNumber, live, normal, offset, place, reading } from './reading'

/** 重点设备：左边按类型选，中间看读数和曲线，右边看要处理什么 */
export default function KeyDevices({ items, error, onRetry }) {
  const groups = useMemo(() => {
    const map = new Map()
    for (const d of items || []) {
      if (!map.has(d.category)) map.set(d.category, { code: d.category, name: d.categoryText, devices: [] })
      map.get(d.category).devices.push(d)
    }
    return [...map.values()]
  }, [items])
  const [id, setId] = useState(null)
  const [open, setOpen] = useState(null)
  const device = items?.find((d) => d.id === id) || items?.find((d) => d.abnormalCount) || items?.[0]
  const current = groups.find((g) => g.code === device?.category)
  // 先定下来，免得读数一变就跳到别的设备
  useEffect(() => {
    if (device && !id) setId(device.id)
  }, [device, id])

  if (error) return <Card title="重点设备"><ErrorBox error={error} onRetry={onRetry} /></Card>
  if (!items) return <Card title="重点设备"><Loading on style={{ minHeight: 200 }} /></Card>
  if (!items.length) return <Card title="重点设备"><Empty text="还没有重点设备，在台账里修改设备时勾选" /></Card>
  return (
    <div className="dv-key">
      <Card title="重点设备" bodyStyle={{ padding: '4px 10px 10px' }}>
        {groups.map((g) => {
          const abnormal = g.devices.filter((d) => d.abnormalCount).length
          const shown = open === g.code
          return (
            <div key={g.code}>
              <button className="dv-type" aria-pressed={g === current} aria-expanded={shown}
                onClick={() => {
                  setOpen(shown ? null : g.code)
                  if (g !== current) setId(g.devices[0].id)
                }}>
                <span className="dv-symbol"><Icon name={iconOf(g.code)} size={18} /></span>
                <b>{g.name}</b><small>{g.devices.length} 台</small>
                {abnormal > 0 && <em>{abnormal} 台偏离</em>}
                <Icon name="ChevronRight" size={15} />
              </button>
              {shown && (
                <div className="dv-names">
                  {g.devices.map((d) => (
                    <button key={d.id} aria-current={d.id === device.id} onClick={() => setId(d.id)}>
                      <span>{d.name}</span>{d.abnormalCount > 0 ? <em>偏离</em> : <small>{d.displayStatusText}</small>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </Card>
      <OneDevice key={device.id} device={device} siblings={current.devices} onPick={setId} />
    </div>
  )
}

function OneDevice({ device, siblings, onPick }) {
  const [now, setNow] = useState({ data: null, error: null })
  const [pointId, setPointId] = useState(null)
  const load = () => latest(device.id).then((data) => setNow({ data, error: null }), (error) => setNow({ data: null, error }))
  usePolling(load, 30_000)
  const status = now.data?.displayStatus
  const points = now.data?.points || []
  const shown = points.filter(isNumber)
  const point = shown.find((p) => p.pointId === pointId) || (live(status) && shown.find(offset)) || shown[0]
  return (
    <>
      <Card bodyStyle={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '14px 16px 12px' }}>
        <div className="dv-top">
          <select className="inp" aria-label="选择重点设备" value={device.id} onChange={(e) => onPick(e.target.value)}>
            {siblings.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <span className="dv-place"><Icon name="MapPin" size={14} />{place(device)}</span>
          {now.data && <StatusTag code={status} text={now.data.displayStatusText} />}
          {points.filter((p) => !isNumber(p)).map((p) => (
            <span key={p.pointId} className="dv-flag">{p.name} <b>{reading(p, device.category).value}</b></span>
          ))}
        </div>
        {now.error ? <ErrorBox error={now.error} onRetry={load} /> : (
          <Loading on={!now.data} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="dv-metrics">
              {shown.map((p) => {
                const r = reading(p)
                const off = live(status) && offset(p)
                return (
                  <button key={p.pointId} aria-pressed={p === point} onClick={() => setPointId(p.pointId)}>
                    <span>{p.name}{off && <em>{off}</em>}</span>
                    <strong className={off ? 'dv-off' : ''}>{r.value}<small>{r.unit}</small></strong>
                    {normal(p) && <span className="muted">正常 {normal(p)}</span>}
                  </button>
                )
              })}
            </div>
            {point && <Trend key={point.pointId} point={point} at={point.collectedAt} />}
            {now.data && !points.length && <Empty text="还没有配测点" />}
          </Loading>
        )}
      </Card>
      <Todo device={device} status={status} points={points} loaded={!!now.data} />
    </>
  )
}

/** 要处理的：读数偏离、模型诊断和没归档的事件 */
function Todo({ device, status, points, loaded }) {
  const { permissions } = useSession()
  const seeEvents = can(permissions, 'event:view')
  const events = useLoad(() => (seeEvents ? listEvents({ deviceId: device.id, scope: 'OPEN', pageSize: 5 }) : Promise.resolve({ items: [] })), [device.id])
  const [team, setTeam] = useState(null)
  const off = live(status) ? points.filter((p) => offset(p)) : []
  const list = events.data?.items || []
  const add = async () => {
    try {
      setTeam(await orderTeam())
    } catch (e) {
      toast(e.message, 'alarm')
    }
  }
  return (
    <Card title="需处理" bodyStyle={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Loading on={!loaded || (!events.data && !events.error)} style={{ flex: 1, minHeight: 80, overflow: 'auto' }}>
        {loaded && !live(status) && (
          <div className="dv-warn"><Icon name="WifiOff" size={17} />{status === 'OFFLINE' ? '设备离线，去现场检查供电和网络' : '收不到这台设备的读数'}</div>
        )}
        {off.map((p) => {
          const r = reading(p)
          return (
            <div key={p.pointId} className="dv-warn">
              <Icon name="CircleAlert" size={17} />
              <span><b>{p.name}{offset(p)}</b> {r.value} {r.unit}，{dateTime(p.collectedAt).slice(11, 16)}</span>
            </div>
          )
        })}
        {device.healthNote && (
          <div className="dv-warn">
            <Icon name="CircleAlert" size={17} /><span><b>模型诊断</b> {device.healthNote}，{dateTime(device.healthScoredAt).slice(5, 16)}</span>
          </div>
        )}
        {events.error ? <ErrorBox error={events.error} onRetry={events.reload} /> : list.map((e) => (
          <button key={e.id} className="dv-event" onClick={() => go('#/events/pending/' + e.id)}>
            <StatusTag code={e.status} text={e.statusText} /><span>{e.title}</span><Icon name="ChevronRight" size={14} />
          </button>
        ))}
        {loaded && live(status) && !off.length && !device.healthNote && events.data && !list.length && <Empty icon="CircleCheck" text="读数正常，没有待处理的事" />}
      </Loading>
      {can(permissions, 'event:dispatch') && (
        <button className="btn pri" onClick={add}><Icon name="ClipboardPlus" size={15} />新建维保工单</button>
      )}
      {team && (
        <CreateOrder device={{ id: device.id, name: device.name, assetNo: device.assetNo }} team={team} onClose={() => setTeam(null)}
          onSaved={(o) => {
            setTeam(null)
            toast(`已派给${o.assigneeName}`, 'success')
          }} />
      )}
    </Card>
  )
}
