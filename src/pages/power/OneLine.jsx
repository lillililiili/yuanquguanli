// 一次主接线图。位置和连线都从接口来，这里只管画。
import { num } from '../../format'

const GREEN = '#0a8f80'
const GRAY = '#b4bfbd'
const COLOR = { PV: '#d98a06', STORAGE: '#6b5ce7' }
const STATE = {
  CLOSED: { fill: '#e5484d', stroke: '#e5484d' },
  OPEN: { fill: '#fff', stroke: '#2fb36a' },
  UNKNOWN: { fill: '#eef2f1', stroke: GRAY },
}
/** 有数才带单位，没数只显示一个横线 */
export const withUnit = (v, digits, unit) => (v == null ? '—' : `${num(v, digits)} ${unit}`)
export const storageText = (kw) =>
  kw == null ? '—' : Math.abs(kw) < 0.05 ? '待命' : `${kw > 0 ? '放电' : '充电'} ${num(Math.abs(kw), 1)} kW`

const Label = ({ x, y, children, size = 11.5, color = '#4d5f5d', bold, anchor = 'start' }) => (
  <text x={x} y={y} fontSize={size} fill={color} fontWeight={bold ? 700 : 400} textAnchor={anchor}>{children}</text>
)

/** 正在按报警规则超限的量标红，例：油温 */
const Over = ({ live, metric, children }) =>
  live?.alarmMetrics.includes(metric) ? <tspan fill="#d92d32" fontWeight="700">{children}</tspan> : children

/** 能点的范围：左、上、宽、高，都从元件位置算起。字和图形之间的空隙也能点到 */
const HIT = {
  LINE: [-75, -20, 150, 34], TRANSFORMER: [-18, -28, 150, 56], METER: [-90, -12, 180, 24], BREAKER: [-12, -13, 24, 26],
}
const LEAF = [-38, -10, 76, 72]

function Shape({ n, live, end, tie }) {
  const { x, y } = n
  if (n.type === 'LINE') {
    return (
      <>
        <Label x={x} y={y - 8} size={13} bold color="#1d2b2a" anchor="middle">{n.name}</Label>
        <Label x={x} y={y + 8} anchor="middle"><Over live={live} metric="VOLTAGE_KV">{withUnit(live?.voltageKv, 2, 'kV')}</Over> · <Over live={live} metric="CURRENT_A">{withUnit(live?.currentA, 1, 'A')}</Over></Label>
      </>
    )
  }
  if (n.type === 'BREAKER') {
    const s = STATE[live?.switchState] || STATE.UNKNOWN
    return (
      <>
        <rect x={x - 8} y={y - 11} width="16" height="22" rx="2" strokeWidth="2" {...s} />
        {!end && (tie
          ? <Label x={x} y={y + 28} anchor="middle">{n.name}</Label>
          : <Label x={x + 16} y={y + 4}>{n.name}</Label>)}
      </>
    )
  }
  if (n.type === 'TRANSFORMER') {
    return (
      <>
        <circle cx={x} cy={y - 10} r="16" fill="#fff" stroke={GREEN} strokeWidth="2.2" />
        <circle cx={x} cy={y + 10} r="16" fill="none" stroke={GREEN} strokeWidth="2.2" />
        <Label x={x + 26} y={y - 4} size={12} bold color="#1d2b2a">{n.name}</Label>
        <Label x={x + 26} y={y + 13}><Over live={live} metric="APPARENT_KVA">{withUnit(live?.apparentKva, 1, 'kVA')}</Over> · <Over live={live} metric="OIL_TEMP_C">{withUnit(live?.oilTempC, 1, '℃')}</Over></Label>
      </>
    )
  }
  if (n.type === 'METER') {
    return (
      <>
        <circle cx={x} cy={y} r="11" fill="#fff" stroke={GREEN} strokeWidth="2" />
        <Label x={x} y={y + 4} size={9} color={GREEN} bold anchor="middle">kWh</Label>
        <Label x={x + 16} y={y + 4}>{n.name}</Label>
        <Label x={x - 18} y={y + 4} size={12} bold color={GREEN} anchor="end"><Over live={live} metric="POWER_KW">{withUnit(live?.powerKw, 1, 'kW')}</Over></Label>
      </>
    )
  }
  const names = n.name.split('|')
  const color = COLOR[n.type] || GREEN
  // 送电给园区的箭头朝上，用电的朝下
  const up = n.type === 'PV' || (n.type === 'STORAGE' && live?.powerKw > 0)
  return (
    <>
      <path d={up ? `M${x - 5} ${y} h10 l-5 -8 z` : `M${x - 5} ${y - 8} h10 l-5 8 z`} fill={live?.powerKw == null ? GRAY : color} />
      {names.map((t, i) => <Label key={t} x={x} y={y + 16 + i * 14} color="#1d2b2a" anchor="middle">{t}</Label>)}
      <Label x={x} y={y + 18 + names.length * 14} size={12} bold color={color} anchor="middle">
        <Over live={live} metric="POWER_KW">{n.type === 'STORAGE' ? storageText(live?.powerKw) : withUnit(live?.powerKw, 1, 'kW')}</Over>
      </Label>
      {n.type === 'STORAGE' && (
        <Label x={x} y={y + 33 + names.length * 14} anchor="middle">电量 <Over live={live} metric="SOC_PCT">{withUnit(live?.socPct, 1, '%')}</Over></Label>
      )}
    </>
  )
}

const Hit = ({ n }) => {
  const [dx, dy, w, h] = HIT[n.type] || LEAF
  return <rect x={n.x + dx} y={n.y + dy} width={w} height={h} fill="transparent" />
}

export default function OneLine({ topology, realtime, onPick }) {
  const nodes = topology.nodes.map((n) => ({ ...n, x: +n.posX, y: +n.posY }))
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))
  const live = Object.fromEntries(realtime.map((r) => [r.nodeId, r]))
  const near = (id) =>
    topology.links.flatMap((l) => (l.fromNodeId === id ? [byId[l.toNodeId]] : l.toNodeId === id ? [byId[l.fromNodeId]] : []))
  const isBus = (n) => n.type === 'BUS'
  // 两头都接母线的是母联；母线长度盖住接在上面的元件，母联只伸到它旁边
  const tie = (n) => n.type === 'BREAKER' && near(n.id).filter(isBus).length > 1
  const span = Object.fromEntries(
    nodes.filter(isBus).map((b) => {
      const xs = near(b.id).filter((n) => !tie(n)).map((n) => n.x)
      return [b.id, [Math.min(b.x, ...xs) - 25, Math.max(b.x, ...xs) + 25]]
    }),
  )
  const point = (n, other) => ({ x: isBus(n) ? Math.max(span[n.id][0], Math.min(span[n.id][1], other.x)) : n.x, y: n.y })
  const xs = nodes.flatMap((n) => (isBus(n) ? span[n.id] : [n.x]))
  const ys = nodes.map((n) => n.y)
  const left = Math.min(...xs) - 60
  const top = Math.min(...ys) - 26
  const box = [left, top, Math.max(...xs) + 60 - left, Math.max(...ys) + 72 - top]
  return (
    <svg className="pw-line" viewBox={box.join(' ')} role="img" aria-label="一次主接线图">
      {topology.links.map((l) => {
        const [f, t] = [byId[l.fromNodeId], byId[l.toNodeId]]
        const [a, b] = [point(f, t), point(t, f)]
        const end = [f, t].find((n) => live[n.id]?.powerKw != null)
        const kw = end ? +live[end.id].powerKw : null
        // 测到功率的才画成流动的；负数是反方向
        const moving = kw != null && Math.abs(kw) >= 0.05
        return (
          <line key={l.fromNodeId + '-' + l.toNodeId} x1={a.x} y1={a.y + (f.type === 'LINE' ? 14 : 0)} x2={b.x} y2={b.y}
            stroke={moving ? COLOR[end.type] || GREEN : '#9fb3b0'} strokeWidth="2"
            className={moving ? (kw < 0 ? 'pw-flow back' : 'pw-flow') : ''} />
        )
      })}
      {nodes.filter(isBus).map((b) => (
        <g key={b.id}>
          <line x1={span[b.id][0]} x2={span[b.id][1]} y1={b.y} y2={b.y} stroke="#1d6f66" strokeWidth="5" />
          <Label x={span[b.id][0]} y={b.y - 10}>{b.name}</Label>
        </g>
      ))}
      {nodes.filter((n) => !isBus(n)).map((n) => (
        <g key={n.id} className="pw-node" role="button" tabIndex={0} aria-label={n.name.replace('|', ' ')}
          onClick={() => onPick(n)} onKeyDown={(e) => e.key === 'Enter' && onPick(n)}>
          <Hit n={n} />
          <Shape n={n} live={live[n.id]} tie={tie(n)} end={near(n.id).some((x) => ['LOAD', 'PV', 'STORAGE'].includes(x.type))} />
        </g>
      ))}
    </svg>
  )
}
