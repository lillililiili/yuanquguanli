// P05 楼层设备：左边房间或清单，右边这个房间的设备，再点看详情。没有图纸（docs/01 的 Q08），按房间编号排
import { useEffect, useRef, useState } from 'react'
import { getBuilding, getFloor } from '../../api/asset'
import { go } from '../../bus'
import Icon from '../../components/Icon'
import { Empty, ErrorBox, Loading, StatusTag } from '../../components/base'
import { dateTime, text } from '../../format'
import { can, useSession } from '../../session'
import { iconOf } from '../ops/icons'
import { useLoad } from '../power/useLoad'
import DevicePanel from './DevicePanel'
import Picture from './Picture'
import { useLive } from './live'
import { GROUPS, arrange, inGroup, isBad, roomWords } from './state'
import './floor.css'

const roomTitle = (r) => [r.code, r.name].filter(Boolean).join(' ')

export default function Floor({ building, floorId, deviceId }) {
  const { data, error, reload } = useLive(() => getFloor(floorId))
  const siblings = useLoad(() => getBuilding(building.id), [building.id])
  const [view, setView] = useState('rooms')
  const [group, setGroup] = useState('all')
  const [badOnly, setBadOnly] = useState(false)
  const [words, setWords] = useState('')
  const [roomId, setRoomId] = useState(null)
  const side = useRef(null)
  const base = `#/twin/${building.id}/`
  const pick = (id) => go(base + floorId + (id ? '/' + id : ''))
  useEffect(() => {
    if (side.current) side.current.scrollTop = 0
  }, [deviceId, roomId])

  if (error) return <div className="card"><ErrorBox error={error} onRetry={reload} /></div>
  if (!data) return <Loading on style={{ minHeight: 300 }} />
  if (data.buildingId !== building.id) return <Empty text="没有这一层" />
  const { rooms, common, devices } = arrange(data)
  const places = [...rooms, ...(common ? [common] : [])]
  const device = devices.find((d) => d.id === deviceId)
  const room = places.find((r) => (device ? r.devices.includes(device) : r.id === roomId))
    || places.find((r) => r.tone === 'danger') || places.find((r) => isBad(r.tone)) || places[0]
  const placeOf = (d) => roomTitle(places.find((r) => r.devices.includes(d)))
  const visible = (d) => inGroup(group, d) && (!badOnly || isBad(d.tone))
  const bad = devices.filter((d) => isBad(d.tone)).length
  const count = (status) => devices.filter((d) => d.displayStatus === status).length
  const offline = count('OFFLINE')
  const unknown = count('UNKNOWN')
  const key = words.trim().toLowerCase()
  const listed = devices.filter((d) => visible(d) && (!key || [d.name, d.assetNo, d.pointCode, placeOf(d)].some((v) => v?.toLowerCase().includes(key))))
  const floors = siblings.data?.floors || []
  const at = floors.findIndex((f) => f.id === floorId)
  const pickRoom = (r) => {
    setRoomId(r.id)
    pick(null)
  }
  const filter = (next) => {
    setGroup(next)
    setBadOnly(false)
  }
  const few = rooms.length <= 4
  return (
    <div className="floor-overview tw-floor">
      <section className="card fl-main">
        <header className="fl-toolbar">
          <h2>{building.name}{floors.length > 1 && ' · ' + data.name}</h2>
          {floors.length > 1 && (
            <div className="fl-floor-select">
              <button aria-label="下一层" disabled={at === floors.length - 1} onClick={() => go(base + floors[at + 1].id)}><Icon name="ChevronDown" size={16} /></button>
              <select aria-label="切换楼层" value={floorId} onChange={(e) => go(base + e.target.value)}>
                {floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              <button aria-label="上一层" disabled={at === 0} onClick={() => go(base + floors[at - 1].id)}><Icon name="ChevronUp" size={16} /></button>
            </div>
          )}
          <span className="fl-totals">{rooms.length} 个房间 · {devices.length} 台设备</span>
          <div className="seg fl-views">
            {[['rooms', 'PanelsTopLeft', '房间分布'], ['list', 'List', '设备清单']].map(([v, icon, name]) => (
              <button key={v} aria-pressed={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}><Icon name={icon} size={15} />{name}</button>
            ))}
          </div>
        </header>
        {devices.length > 0 && (
          <div className={'fl-quiet' + (bad ? ' bad' : '')}>
            <Icon name={bad ? 'TriangleAlert' : 'CircleCheck'} size={18} />
            {bad ? '本层有设备异常' : unknown ? '本层没有异常' : '本层设备运行正常'}
            <span>{[`${devices.length - offline - unknown} 台在线`, `${offline} 台离线`, unknown > 0 && `${unknown} 台没有读数`].filter(Boolean).join('　')}</span>
          </div>
        )}
        <div className="fl-filter">
          {GROUPS.map(([k, name]) => {
            const n = devices.filter((d) => inGroup(k, d)).length
            return n > 0 && (
              <button key={k} className={group === k ? 'active' : ''} aria-pressed={group === k} onClick={() => filter(k)}>{name}<span>{n}</span></button>
            )
          })}
          {bad > 0 && (
            <button className={'fl-issues' + (badOnly ? ' active' : '')} aria-pressed={badOnly}
              onClick={() => {
                setGroup('all')
                setBadOnly(!badOnly)
              }}>
              <Icon name={badOnly ? 'SquareCheck' : 'Square'} size={16} />只看异常设备<span>{bad}</span>
            </button>
          )}
        </div>
        {view === 'list' ? (
          <div className="fl-list">
            <div className="fl-search">
              <Icon name="Search" size={16} />
              <input aria-label="搜索设备" placeholder="房间、设备名称或编号" value={words} onChange={(e) => setWords(e.target.value)} />
              <span>共 {listed.length} 台</span>
            </div>
            <div className="fl-scroll">
              <table>
                <thead><tr><th>设备名称</th><th>房间</th><th>资产编号</th><th>状态</th></tr></thead>
                <tbody>
                  {listed.map((d) => (
                    <tr key={d.id} className={d === device ? 'selected' : ''} onClick={() => pick(d.id)}>
                      <td><button className="fl-table-name"><Icon name={iconOf(d.category)} size={16} />{d.name}</button></td>
                      <td>{placeOf(d)}</td>
                      <td>{d.assetNo}</td>
                      <td><StatusTag code={d.displayStatus} text={d.displayStatusText} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!listed.length && <Empty text="没有找到" />}
            </div>
          </div>
        ) : !places.length ? <Empty text="还没有录入房间和设备" /> : (
          <div className="fl-plan tw-plan">
            <div className={'tw-rooms' + (few ? ' few' : '')}>
              {rooms.map((r) => <Room key={r.id} room={r} shown={r.devices.filter(visible)} chosen={r === room} names={few} onPick={() => pickRoom(r)} />)}
            </div>
            {common && (
              <div className={'fl-common' + (common === room ? ' chosen' : '')}>
                <button className="fl-common-label" onClick={() => pickRoom(common)}><Icon name="Waypoints" size={16} />公共区域</button>
                <div className="fl-common-row">
                  {common.devices.filter(visible).map((d) => (
                    <button key={d.id} className={d.tone + (d === device ? ' active' : '')} onClick={() => pick(d.id)}>
                      <Icon name={iconOf(d.category)} size={16} />{d.name}{isBad(d.tone) && <em>{d.displayStatusText}</em>}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      <aside className="fl-side" ref={side}>
        {deviceId && !device && <div className="card"><Empty text="这台设备不在这一层" /></div>}
        {device && (
          <div className="fl-detail">
            <div className="fl-back"><button onClick={() => pickRoom(room)}><Icon name="ChevronLeft" size={16} />{roomTitle(room)}</button></div>
            <Alerts events={data.events.filter((e) => e.deviceId === device.id)} />
            <DevicePanel key={device.id} device={device} />
          </div>
        )}
        {!deviceId && room && (
          <div className="card fl-selected">
            <header><h3>{roomTitle(room)}</h3><span className="fl-count">{room.devices.filter(visible).length} 台设备</span></header>
            <Alerts events={room.events} />
            <div className="fl-info-list">
              {room.devices.filter(visible).map((d) => (
                <button key={d.id} className="fl-info-row" onClick={() => pick(d.id)}>
                  <span className={'fl-type ' + d.tone}><Icon name={iconOf(d.category)} size={18} /></span>
                  <span>{d.name}</span>
                  <span className={'fl-status ' + d.tone}>{text(d.displayStatusText)}</span>
                  <Icon name="ChevronRight" size={14} />
                </button>
              ))}
              {!room.devices.some(visible) && <Empty text={room.devices.length ? '没有符合条件的设备' : '这里没有设备'} />}
            </div>
          </div>
        )}
        {room && <Picture devices={device ? [device] : room.devices} />}
      </aside>
    </div>
  )
}

function Room({ room, shown, chosen, names, onPick }) {
  const words = roomWords(room)
  const icons = [...new Set(shown.map((d) => d.category))]
  return (
    <button className={`fl-room ${room.tone}${chosen ? ' chosen' : ''}${shown.length ? '' : ' empty-room'}`} aria-pressed={chosen} onClick={onPick}>
      <span className="fl-room-name">{room.code && <b>{room.code}</b>}{room.name}</span>
      {names ? (
        <span className="fl-util-items">
          {shown.map((d) => <span key={d.id} className={d.tone}><Icon name={iconOf(d.category)} size={16} />{d.name}</span>)}
        </span>
      ) : (
        <span className="tw-icons">{icons.map((c) => <Icon key={c} name={iconOf(c)} size={22} />)}</span>
      )}
      <span className="fl-room-state">
        {words && <Icon name={{ ok: 'CircleCheck', unknown: 'CircleHelp' }[room.tone] || 'TriangleAlert'} size={15} />}{words || '没有设备'}
      </span>
    </button>
  )
}

/** 没归档的告警，能看事件的人可以点进去 */
function Alerts({ events }) {
  const { permissions } = useSession()
  const see = can(permissions, 'event:view')
  return events.map((e) => (
    <div key={e.id} className={'fl-context' + (e.level === 'URGENT' ? ' danger' : '')}>
      <Icon name="TriangleAlert" size={15} />
      <span className="grow">{e.title}　{dateTime(e.occurredAt).slice(5, 16)}</span>
      {see && <button className="link-btn" onClick={() => go('#/events/pending/' + e.id)}>查看事件</button>}
    </div>
  ))
}
