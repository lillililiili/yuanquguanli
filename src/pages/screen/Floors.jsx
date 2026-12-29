// 楼层分解和室内剖视。floors 从低到高，每层 { floorId, floorNo, floorName, kw, deviceTotal, deviceOffline }
import { useId, useState } from 'react'
import Icon from '../../components/Icon'
import { Empty } from '../../components/base'
import { num } from '../../format'

const BAD = { ALARM: '告警', OFFLINE: '离线', REPAIRING: '维修中' }
const DEVICE_ICON = {
  AC: 'AirVent', LIGHT: 'Lightbulb', SMOKE: 'Flame', ENV: 'Thermometer', METER: 'Gauge', DOOR: 'DoorOpen', CAMERA: 'Cctv',
  PERIMETER: 'Radar', FAN: 'Fan', AHU: 'Wind', PUMP: 'Droplets', ELEVATOR: 'ArrowUpDown', CHARGER: 'PlugZap', GATE: 'Fence',
}

/** 房间轮廓在 1000×520 的图上占的框，没有轮廓返回 null */
const box = (polygon) => {
  if (!polygon?.length) return null
  const xs = polygon.map((p) => p[0])
  const ys = polygon.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

function Decks({ name, floors, current, detail, onFloor }) {
  const id = useId().replace(/:/g, '')
  const count = floors.length
  const at = floors.findIndex((f) => f.floorId === current)
  const depth = count < 4 ? 0.32 : count < 7 ? 0.225 : 0.15
  const step = Math.min(116, (445 - depth * 520) / Math.max(1, count - 1))
  const gap = count > 1 ? 30 : 0
  const slab = Math.min(32, step * 0.6)
  const lift = (i) => i * step + (i >= at && at > 0 ? gap : 0) + (i > at ? gap : 0)
  const rise = depth * 520
  const base = (612 + lift(count - 1) + 70 - rise - slab) / 2
  return (
    <svg className="sf-stack" viewBox="0 0 960 620" role="group" aria-label={name + '楼层分解'}>
      <defs>
        <pattern id={id + 'grid'} width="45" height="45" patternUnits="userSpaceOnUse">
          <path d="M45 0H0V45" fill="none" stroke="currentColor" strokeOpacity=".28" strokeWidth="1.6" />
        </pattern>
        <linearGradient id={id + 'glass'} x1="0" x2=".7" y1="0" y2="1">
          <stop stopColor="#277088" stopOpacity=".86" /><stop offset="1" stopColor="#09263d" stopOpacity=".92" />
        </linearGradient>
        <linearGradient id={id + 'glassOn'} x1="0" x2=".9" y1="0" y2=".4">
          <stop stopColor="#86653b" /><stop offset=".55" stopColor="#684820" /><stop offset="1" stopColor="#312f26" />
        </linearGradient>
      </defs>
      {[0, 1, 2].map((k) => (
        <rect key={k} transform={`matrix(.42 -.07 .26 ${depth} 85 ${base + slab + 6 + k * 6})`} x="-55" y="-44" width="1110" height="608" rx="10"
          fill={k ? 'none' : '#123b50'} stroke="#39e9eb" strokeWidth={k ? 2 : 4} strokeOpacity={1 - k * 0.3} />
      ))}
      {floors.map((f, i) => {
        const on = i === at
        const y = base - lift(i)
        const x = on ? 32 : 85
        const labelY = y + rise - 70 + slab / 2
        const pick = () => onFloor(f.floorId)
        return (
          <g key={f.floorId} className={'sf-deck' + (on ? ' is-selected' : '')} role="button" tabIndex="0" aria-pressed={on}
            aria-label={`${f.floorName} ${num(f.kw, 1)} kW`} onClick={pick}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              pick()
            }}>
            <g transform={`translate(${x} ${y})`} className="sf-body">
              <g transform={`matrix(1 ${rise / 135.2} 0 1 0 0)`}>
                <rect width="135.2" height={slab} fill={on ? '#715226' : '#10344c'} stroke="currentColor" />
                {Array.from({ length: 9 }, (_, k) => (
                  <rect key={k} x={k * 15 + 1.7} y="3" width="11.5" height={Math.max(0, slab - 6)} fill="currentColor" fillOpacity={0.14 + 0.11 * (k % 3)} />
                ))}
              </g>
              <g transform={`matrix(1 -0.166667 0 1 135.2 ${rise})`}>
                <rect width="420" height={slab} fill={on ? '#876234' : '#18425a'} stroke="currentColor" />
                {Array.from({ length: 28 }, (_, k) => (
                  <rect key={k} x={k * 15 + 1.7} y="3" width="11.5" height={Math.max(0, slab - 6)} fill="currentColor" fillOpacity={0.12 + 0.1 * ((k * 13 + i * 7) % 5)} />
                ))}
              </g>
              <g transform={`matrix(.42 -.07 .26 ${depth} 0 0)`}>
                <rect width="1000" height="520" fill={`url(#${id}${on ? 'glassOn' : 'glass'})`} stroke="currentColor" strokeWidth="5" />
                <rect width="1000" height="520" fill={`url(#${id}grid)`} />
                {on && detail?.rooms.map((r) => {
                  const b = box(r.polygon)
                  return b && <rect key={r.id} x={b.x} y={b.y} width={b.w} height={b.h} stroke="currentColor" strokeWidth="4" strokeOpacity=".76" fill="currentColor" fillOpacity=".1" />
                })}
              </g>
            </g>
            <path d={`M${x + 555.2} ${labelY}H705`} stroke="currentColor" strokeOpacity=".65" strokeDasharray={on ? 'none' : '4 4'} />
            <circle cx={x + 555.2} cy={labelY} r={on ? 4 : 2} fill="currentColor" />
            <g transform={`translate(705 ${labelY})`}>
              <rect y="-15" rx="4" width="175" height="30" stroke="currentColor" strokeOpacity={on ? 1 : 0.28} fill={on ? '#4e4027' : '#0a2437'} />
              <text x="14" y="6" fill="currentColor" fontWeight="700" fontSize="19">{f.floorName}</text>
              <text x="161" y="6" textAnchor="end" fill="currentColor" fontSize="17">{num(f.kw, 1)} kW</text>
              {f.deviceOffline > 0 && <circle cx="189" r="5" fill="#ff796a"><title>{f.deviceOffline} 台离线</title></circle>}
            </g>
          </g>
        )
      })}
    </svg>
  )
}

function Interior({ detail, onDevice }) {
  const [picked, setPicked] = useState(null)
  const rooms = detail.rooms.map((r) => ({ ...r, box: box(r.polygon), items: detail.devices.filter((d) => d.roomId === r.id) }))
  const loose = detail.devices.filter((d) => !detail.rooms.some((r) => r.id === d.roomId))
  if (loose.length) rooms.push({ id: 'loose', name: '公共区域', box: null, items: loose })
  if (!rooms.length) return <Empty text="这一层还没有登记房间和设备" />
  const bad = (d) => d.displayStatus in BAD
  const focus = rooms.find((r) => r.id === picked) || rooms.find((r) => r.items.some(bad)) || rooms[0]
  const button = (r) => {
    const hot = r.items.filter(bad).length
    return (
      <button key={r.id} type="button" aria-pressed={r.id === focus.id} onClick={() => setPicked(r.id)}
        className={'sf-room' + (r.box ? '' : ' sf-passage') + (hot ? ' sf-risk' : '')}
        style={r.box && { left: r.box.x / 10 + '%', top: r.box.y / 5.2 + '%', width: r.box.w / 10 + '%', height: r.box.h / 5.2 + '%' }}>
        {r.code && <b>{r.code}</b>}
        <span>{r.name}</span>
        <small>{r.items.length} 台{hot ? ` · ${hot} 异常` : ''}</small>
      </button>
    )
  }
  return (
    <div className="sf-inside">
      {rooms.some((r) => r.box) && <div className="sf-plan">{rooms.filter((r) => r.box).map(button)}</div>}
      {rooms.some((r) => !r.box) && <div className="sf-others">{rooms.filter((r) => !r.box).map(button)}</div>}
      <div className="sf-choices">
        <strong>{[focus.code, focus.name].filter(Boolean).join(' ')}</strong>
        <div className="sf-device-list">
          {focus.items.map((d) => (
            <button type="button" key={d.id} className={'sf-device' + (bad(d) ? ' sf-risk' : '')} disabled={!onDevice} onClick={() => onDevice(d.id)}>
              <Icon name={DEVICE_ICON[d.category] || 'Cpu'} />{d.name}<small>{d.displayStatusText}</small>
            </button>
          ))}
          {!focus.items.length && <span>没有设备</span>}
        </div>
      </div>
    </div>
  )
}

export default function Floors({ name, floors, current, inside, detail, onFloor, onDevice }) {
  const f = floors.find((x) => x.floorId === current)
  return (
    <section className="sf-shell">
      <div className="sf-title">
        <Icon name={inside ? 'Scan' : 'Layers'} />
        <strong>{name}{f && ' · ' + f.floorName}</strong>
        {f && <span>{f.deviceTotal} 台设备</span>}
        {f && <span>{num(f.kw, 1)} kW</span>}
      </div>
      {!f ? <Empty text="这栋楼还没有登记楼层" />
        : !inside ? <Decks {...{ name, floors, current, detail, onFloor }} />
          : detail ? <Interior key={current} {...{ detail, onDevice }} /> : <Empty text="加载中…" icon="Loader" />}
    </section>
  )
}
