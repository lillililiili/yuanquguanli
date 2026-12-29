// P20 园区大屏。没人守着：接口断了留着上一次的数，写明是几点的，通了自己接着走
import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { getFloor, listBuildings } from '../../api/asset'
import { accessSummary } from '../../api/access'
import { energyLoadCurve, energySummary } from '../../api/energy'
import { powerSummary } from '../../api/power'
import { subscribe } from '../../api/push'
import { overviewHome, overviewMap } from '../../api/overview'
import { overviewScreen } from '../../api/screen'
import { go, toast } from '../../bus'
import { dateTime, num } from '../../format'
import { can, useSession } from '../../session'
import Campus from './Campus'
import Floors from './Floors'
import Playback from './Playback'
import { BuildingPanel, Events, Overview, ParkingMap, ParkingPanel, Ranking, Trend } from './panels'
import { GOOD, INFO, NONE, PARKING, RISK, WARN, isSafety, loadTone, valueAt } from './sites'
import { useKept } from './useKept'
import './Screen.css'

export const meta = { page: 'screen', tab: 'main', name: '园区大屏', order: 10, need: 'home:view' }

const LAYERS = [['all', 'Layers', '综合态势'], ['energy', 'Zap', '能源流向'], ['safety', 'ShieldCheck', '安防消防'], ['parking', 'CircleParking', '智慧停车'], ['device', 'Thermometer', '设备环境']]
const MODES = [['campus', 'Box', '园区全景'], ['layers', 'Layers3', '楼层分解'], ['inside', 'Scan', '室内剖视']]
const MANAGE = { all: ['home', 'home:view'], safety: ['security', 'security:view'], parking: ['access', 'access:view'], device: ['ops/devices', 'ops:view'] }
const DAY = 86_400_000
const day = (t) => dateTime(t).slice(0, 10)

/** 园区负荷曲线：这 8 小时和前一天同一段，按时刻查。过去的日子取一次就够 */
function useParkLoad() {
  const past = useRef(new Map())
  return useKept(async () => {
    const now = Date.now()
    const today = day(now)
    const dates = [...new Set([now, now - 9 * 3_600_000, now - DAY, now - DAY - 9 * 3_600_000].map(day))]
    const lists = await Promise.all(dates.map(async (d) => {
      if (past.current.has(d)) return past.current.get(d)
      const { items } = await energyLoadCurve(d)
      // 刚过零点时昨天最后几分钟可能还没算完，过了 10 分钟再记住
      if (d !== today && day(now - 600_000) !== d) past.current.set(d, items)
      return items
    }))
    for (const d of past.current.keys()) if (!dates.includes(d)) past.current.delete(d)
    return new Map(lists.flat().map((p) => [Date.parse(p.time), p.loadKw]))
  }, 60_000)
}

function Clock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const [date, time] = dateTime(now).split(' ')
  return <><strong>{time}</strong><span>{date.replaceAll('-', '.')}</span></>
}

function Header({ back, stale }) {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggle = () =>
    (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => toast('浏览器没有允许全屏，请按 F11', 'info'))
  return (
    <div className="sc-head">
      <div className="sc-date">
        <Icon name="Clock3" /><Clock />
        {stale && <em role="status"><Icon name="WifiOff" />{stale}</em>}
      </div>
      <div className="sc-title"><h1>数智园区运行驾驶舱</h1></div>
      <div className="sc-actions">
        <button onClick={() => go('#/' + back)}><Icon name="PanelsTopLeft" />返回平台</button>
        <button title={full ? '退出全屏' : '全屏'} aria-label={full ? '退出全屏' : '全屏'} onClick={toggle}><Icon name={full ? 'Minimize2' : 'Maximize'} /></button>
      </div>
    </div>
  )
}

export default function Screen({ params }) {
  const { permissions } = useSession()
  const open = (need) => can(permissions, need)
  const canInside = open('twin:view')

  const home = useKept(overviewHome, 15_000)
  const map = useKept(overviewMap, 15_000)
  const now = useKept(powerSummary, 15_000)
  const used = useKept(() => energySummary(), 60_000)
  const gate = useKept(() => accessSummary(), 15_000)
  const eight = useKept(overviewScreen, 60_000)
  const park = useParkLoad()
  const list = useKept(listBuildings, 600_000)
  // 有新事件或事件有变化，马上取一次，不等下一轮
  const canEvents = open('event:view')
  useEffect(() => {
    if (!canEvents) return
    let timer = null
    const soon = () => {
      timer ??= setTimeout(() => {
        timer = null
        home.reload()
        map.reload()
      }, 1000) // 几条推送连着来，1 秒最多取一次
    }
    const stop = subscribe('event', soon, soon)
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [canEvents])

  const [layer, setLayer] = useState('energy')
  const [mode, setMode] = useState('campus')
  const [selected, setSelected] = useState('B1')
  const [floorId, setFloorId] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const [hours, setHours] = useState(4)
  const [cursor, setCursor] = useState(null)
  const [eventId, setEventId] = useState(null)
  const [zone, setZone] = useState(null)

  // —— 时间 ——
  const allTimes = useMemo(() => (eight.data?.times || []).map((t) => Date.parse(t)), [eight.data])
  const times = useMemo(() => allTimes.slice(-(hours * 12 + 1)), [allTimes, hours])
  // 时间往前走，正在看的时刻滑出去了就回到现在
  const seen = cursor != null && times.includes(cursor) ? cursor : null
  const index = seen == null ? null : allTimes.indexOf(seen)
  const today = useMemo(() => times.map((t) => park.data?.get(t) ?? null), [times, park.data])
  const before = useMemo(() => times.map((t) => park.data?.get(t - DAY) ?? null), [times, park.data])

  // —— 楼栋和楼层 ——
  const buildings = useMemo(() => {
    const loads = new Map(eight.data?.buildings.map((b) => [b.buildingId, b]))
    const states = new Map(map.data?.buildings.map((b) => [b.id, b]))
    return (list.data || []).map((b) => {
      const x = loads.get(b.id)
      return { ...states.get(b.id), ...x, id: b.id, code: b.code, name: b.name, kw: valueAt(x?.loadKw, index) }
    })
  }, [list.data, eight.data, map.data, index])
  const b = buildings.find((x) => x.code === selected) || (selected === PARKING ? null : buildings[0])
  const picked = b?.code || PARKING
  const floors = useMemo(() => (eight.data?.floors || []).filter((f) => f.buildingId === b?.id)
    .map((f) => ({ ...f, kw: valueAt(f.loadKw, index), kwh: valueAt(f.energyKwh, index) })), [eight.data, b?.id, index])
  const floor = floors.find((f) => f.floorId === floorId) || floors[0]
  const needDetail = canInside && floor && (mode !== 'campus' || layer === 'device')
  const detail = useKept(async () => (needDetail ? getFloor(floor.floorId) : null), 30_000, needDetail ? floor.floorId : '')

  // —— 事件 ——
  const latest = home.data?.events?.latest
  const events = layer === 'safety' ? latest?.filter((e) => isSafety(e.category)) : latest
  const openTotal = home.data?.events?.openTotal
  const eventTotal = layer !== 'safety' ? openTotal : openTotal === latest?.length ? events?.length : null

  const live = () => setCursor(null)
  const show = (code, floorOf) => {
    setSelected(code)
    setFloorId(floorOf || null)
  }
  const pick = (code) => {
    const id = buildings.find((x) => x.code === code)?.id
    const e = id && events?.find((x) => x.buildingId === id)
    show(code, e?.floorId)
    setZone(null)
    setEventId(e ? e.id : null)
    if (code === PARKING) {
      setMode('campus')
      if (layer !== 'safety') setLayer('parking')
    } else if (layer === 'parking') setLayer('energy')
  }
  const chooseLayer = (next) => {
    live()
    setZone(null)
    setExpanded(false)
    setMode('campus')
    setLayer(next)
    if (next === 'parking') show(PARKING)
    else if (picked === PARKING) show('B1')
  }
  const locate = (e) => {
    live()
    setZone(null)
    setExpanded(false)
    setMode('campus')
    setEventId(e.id)
    const at = buildings.find((x) => x.id === e.buildingId)
    if (!at) return toast('这条告警没有登记楼栋，图上定不了位', 'info')
    show(at.code, e.floorId)
    if (layer === 'parking') setLayer('all')
  }
  const chooseMode = (next) => {
    live()
    setZone(null)
    setExpanded(false)
    if (next !== 'campus' && picked === PARKING) {
      show('B1')
      setLayer('energy')
    }
    setMode(next)
  }
  const chooseFloor = (id) => {
    setFloorId(id)
    if (mode === 'campus') chooseMode('layers')
  }
  useEffect(() => {
    const fn = (e) => {
      if (e.key !== 'Escape') return
      setZone(null)
      setExpanded(false)
    }
    addEventListener('keydown', fn)
    return () => removeEventListener('keydown', fn)
  }, [])

  // —— 图上的标签 ——
  const power = now.data
  const access = gate.data
  const zones = access?.spaceTotal == null ? null : eight.data?.parkingZones
  const alarm = (count, urgent) => [`${count} 条告警`, urgent ? RISK : WARN]
  const pinOf = (x) => {
    if (layer === 'energy') {
      if (x.code !== 'E1') return [num(x.kw, 1) + (x.kw == null ? '' : ' kW'), loadTone(x.kw)]
      return seen != null || power?.storageKw == null ? ['—', NONE] : [`${power.storageModeText} ${num(Math.abs(power.storageKw), 1)} kW`, INFO]
    }
    if (layer === 'parking') return ['', NONE]
    if (layer === 'safety') {
      if (!x.byCategory) return ['—', NONE]
      const mine = x.byCategory.filter((c) => isSafety(c.category))
      return mine.length ? alarm(mine.reduce((n, c) => n + c.count, 0), mine.some((c) => c.topLevel === 'URGENT')) : ['没有告警', GOOD]
    }
    if (layer === 'device') {
      if (!x.deviceTotal) return ['—', NONE]
      return x.deviceOnline == null ? ['未接入', NONE] : [`在线 ${num((x.deviceOnline / x.deviceTotal) * 100, 1)}%`, x.deviceOffline ? WARN : GOOD]
    }
    if (x.openEventCount == null) return ['—', NONE]
    if (x.openEventCount > 0) return alarm(x.openEventCount, x.topLevel === 'URGENT')
    if (x.deviceOffline > 0) return [`${x.deviceOffline} 台离线`, WARN]
    if (x.code === 'E1' && power?.socPct != null) return [`储能电量 ${num(power.socPct)}%`, INFO]
    return x.deviceOnline ? ['运行正常', GOOD] : ['未接入', NONE]
  }
  const pins = [
    ...buildings.map((x) => {
      const [value, tone] = pinOf(x)
      return { code: x.code, name: x.name, value, tone: layer === 'parking' && x.code === picked ? WARN : tone }
    }),
    { code: PARKING, name: '停车场', tone: zones ? INFO : NONE,
      value: ['safety', 'device'].includes(layer) ? '' : zones ? `空余 ${num(access.spaceFree)} 位` : access ? '未接入' : '—' },
  ]
  const energyLines = useMemo(() => layer === 'energy' && {
    loads: Object.fromEntries(buildings.filter((x) => x.code !== 'E1').map((x) => [x.code, x.kw])),
    storageFlow: seen != null ? 0 : power?.storageMode === 'CHARGE' ? 1 : power?.storageMode === 'DISCHARGE' ? -1 : 0,
  }, [layer, buildings, power?.storageMode, seen])

  const legend = {
    energy: [[loadTone(0), '< 150 kW'], [loadTone(150), '150 – 299.9 kW'], [loadTone(300), '≥ 300 kW'], [null, '配电路径示意']],
    all: [[GOOD, '运行正常'], [WARN, '有告警或离线'], [RISK, '有紧急告警']],
    safety: [[GOOD, '没有告警'], [WARN, '有告警'], [RISK, '有紧急告警']],
    parking: zones ? [[null, `在园车辆 ${num(access.carsInPark)}`], [null, `充电车位空余 ${num(access.chargerFree)} / ${num(access.chargerTotal)}`]] : [],
    device: [[null, `设备 ${num(home.data?.device?.total)} 台`], [null, `在线 ${num(home.data?.device?.onlineCount)} 台`]],
  }[layer]

  // —— 断线 ——
  const blocks = [home, map, now, used, gate, eight, park, list]
  const broken = blocks.filter((x) => x.error)
  const lastAt = Math.min(...broken.map((x) => x.at ?? Infinity))
  const stale = broken.length ? (Number.isFinite(lastAt) ? `数据停在 ${dateTime(lastAt).slice(11, 16)}，正在重连` : '取不到数据，正在重连') : ''

  const [manage, need] = MANAGE[layer] || []
  const ranked = buildings.map((x) => ({ code: x.code, name: x.name, kw: x.kw }))
  return (
    <div className="sc-shell">
      <Header back={params.length ? params.map(encodeURIComponent).join('/') : 'home'} stale={stale} />
      <div className="sc-grid">
        <aside className="sc-side sc-left">
          <Overview {...{ power, openTotal, open }} energy={used.data} device={home.data?.device} />
          <Trend {...{ times, today, before, hours, cursor: seen }} now={power?.loadKw} setHours={setHours}
            onTime={(t) => {
              if (layer !== 'energy' || mode !== 'campus') chooseLayer('energy')
              setCursor(t === times.at(-1) ? null : t)
            }} />
          <Ranking items={ranked} selected={picked} onPick={pick} cursor={seen} more={open('energy:view') && '#/energy'} />
        </aside>
        <main className={'sc-stage' + (expanded ? ' sc-expanded' : '')}>
          <div className="sc-tabs">
            {LAYERS.map(([id, icon, name]) => <button key={id} aria-pressed={layer === id} onClick={() => chooseLayer(id)}><Icon name={icon} />{name}</button>)}
          </div>
          <div className="sc-space">
            {zone && zones ? <ParkingMap {...{ zones, zone, setZone }} />
              : mode === 'campus' || !b ? <Campus {...{ pins, expanded, setExpanded }} energy={energyLines} selected={picked} onPick={pick} />
                : <Floors name={b.name} floors={floors} current={floor?.floorId} inside={mode === 'inside'} detail={detail.data} onFloor={chooseFloor}
                    onDevice={open('ops:view') ? (id) => go('#/ops/devices/' + id) : null} />}
          </div>
          {mode === 'campus' && !zone && <div className="sc-legend">{legend.map(([tone, name]) => <span key={name}>{tone && <i style={{ background: tone }} />}{name}</span>)}</div>}
          <div className="sc-modes">
            {MODES.filter(([id]) => id !== 'inside' || canInside).map(([id, icon, name]) => (
              <button key={id} aria-pressed={id === mode} onClick={() => chooseMode(id)}><Icon name={icon} />{name}</button>
            ))}
          </div>
          {layer === 'energy'
            ? <Playback key={hours + (times.length > 1)} times={times} cursor={seen} setCursor={setCursor} events={latest || []} onLocate={locate} />
            : (
              <div className="sc-context">
                <Icon name="MapPin" />{map.data?.parkName || '—'}<span>/</span>{mode === 'campus' ? LAYERS.find((x) => x[0] === layer)[2] : b?.name}
                {open(need) && <button onClick={() => go('#/' + manage)}>进入管理<Icon name="ArrowUpRight" /></button>}
              </div>
            )}
        </main>
        <aside className="sc-side sc-right">
          {b ? (
            <BuildingPanel {...{ b, buildings, floors, layer, canInside }} f={floor} detail={detail.data} onPick={pick} onFloor={chooseFloor} setMode={chooseMode} />
          ) : (
            <ParkingPanel {...{ access, zones, zone }} more={open('access:view') && '#/access'}
              onZone={open('access:view') ? (z) => {
                chooseLayer('parking')
                setZone(z)
              } : null} />
          )}
          <Events title={layer === 'safety' ? '安防消防告警' : '实时告警'} items={events} total={eventTotal} current={eventId} onLocate={locate} canOpen={canEvents} />
        </aside>
      </div>
    </div>
  )
}
