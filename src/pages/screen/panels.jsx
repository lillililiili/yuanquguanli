// 大屏左右两侧的几块
import { useEffect, useMemo, useState } from 'react'
import Icon from '../../components/Icon'
import Chart from '../../components/Chart'
import { Empty } from '../../components/base'
import { latest } from '../../api/iot'
import { parkingSpaces } from '../../api/access'
import { go } from '../../bus'
import { dateTime, num } from '../../format'
import { EVENT_ICON, GOOD, isSafety, levelTone, loadTone } from './sites'
import { useKept } from './useKept'

const clock = (t) => dateTime(t).slice(11, 16)

export function Section({ title, extra, kind = '', children }) {
  return (
    <section className={'sc-box ' + kind}>
      <header><h3>{title}</h3>{extra}</header>
      {children}
    </section>
  )
}

export function More({ to, children }) {
  return to && <button className="sc-inline" onClick={() => go(to)}>{children}<Icon name="ChevronRight" /></button>
}

/** open(权限) 有权限才返回 true，没权限的数能看、不能点 */
export function Overview({ power, energy, device, openTotal, open }) {
  const items = [
    ['Zap', '实时负荷', num(power?.loadKw, 1), 'kW', open('energy:view') && '#/energy'],
    ['Server', '设备在线率', num(device?.onlineRatePct, 1), '%', open('ops:view') && '#/ops/devices'],
    ['Sun', '光伏发电功率', num(power?.pvKw, 1), 'kW', open('power:view') && '#/power'],
    ['BellRing', '待处理告警', num(openTotal), '条', open('event:view') && '#/events'],
  ]
  return (
    <Section title="运行总览" kind="sc-overview">
      <div className="sc-kpis">
        {items.map(([icon, name, value, unit, to]) => (
          <button key={name} disabled={!to} onClick={() => go(to)}>
            <span><Icon name={icon} />{name}</span><div><b>{value}</b> {unit}</div>
          </button>
        ))}
      </div>
      <div className="sc-summary">
        <span>今日用电 <b>{num(energy?.energyKwh, 1)}</b> kWh</span>
        <span>碳排 <b>{num(energy?.carbonKg == null ? null : energy.carbonKg / 1000, 2)}</b> t</span>
      </div>
    </Section>
  )
}

/** today、before 和 times 一样长，是园区每 5 分钟的负荷 */
export function Trend({ times, today, before, now, hours, setHours, cursor, onTime }) {
  const [wide, setWide] = useState(innerWidth)
  useEffect(() => {
    const fn = () => setWide(innerWidth)
    addEventListener('resize', fn)
    return () => removeEventListener('resize', fn)
  }, [])
  const at = cursor == null ? -1 : times.indexOf(cursor)
  const option = useMemo(() => {
    const size = Math.max(10, wide / 128)
    const line = (name, data, color, dashed) => ({
      type: 'line', name, data, symbol: 'none', connectNulls: false, itemStyle: { color },
      lineStyle: { color, width: (dashed ? 0.13 : 0.18) * size, type: dashed ? 'dashed' : 'solid' },
      areaStyle: dashed ? undefined : { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: '#18d9b684' }, { offset: 1, color: '#12d3a904' }] } },
      markLine: !dashed && at >= 0 ? { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: '#ffd079' }, data: [{ xAxis: at }] } : undefined,
    })
    return {
      animation: false,
      grid: { left: 5, right: Math.ceil(size * 1.6), top: size, bottom: 6, containLabel: true },
      tooltip: { trigger: 'axis', confine: true, backgroundColor: '#092938', borderColor: '#236279', textStyle: { color: '#d4fafb', fontSize: size }, valueFormatter: (v) => num(v, 1) + ' kW' },
      xAxis: {
        type: 'category', data: times.map(clock), boundaryGap: false, axisTick: { show: false }, axisLine: { lineStyle: { color: '#214051' } },
        axisLabel: { color: '#95b5c5', fontSize: size, margin: size * 0.7, hideOverlap: true, interval: Math.max(0, (times.length - 1) / 4 - 1), showMaxLabel: true },
      },
      yAxis: { type: 'value', scale: true, splitNumber: 3, axisLabel: { color: '#8babbd', fontSize: size }, splitLine: { lineStyle: { color: '#204253', type: 'dashed' } } },
      series: [line('昨日同期', before, '#7399c6', true), line('今日负荷', today, '#4bf1cb', false)],
    }
  }, [times, today, before, at, wide])
  const empty = [...today, ...before].every((v) => v == null)
  return (
    <Section title="负荷趋势" extra={
      <button className="sc-inline" onClick={() => setHours(hours === 4 ? 8 : 4)} title="切换近 4 小时、近 8 小时">
        <Icon name="Clock4" />近 {hours} 小时<Icon name="ChevronsUpDown" />
      </button>
    }>
      <div className="sc-chart-top"><b>{num(at < 0 ? now : today[at], 1)} kW</b><span>昨日同期</span></div>
      <div className="sc-chart">{empty ? <Empty text="暂无数据" /> : <Chart option={option} onClick={(p) => p.dataIndex != null && onTime(times[p.dataIndex])} />}</div>
    </Section>
  )
}

/** items：[{ code, name, kw }] */
export function Ranking({ items, selected, onPick, cursor, more }) {
  const sorted = [...items].sort((a, b) => (b.kw ?? -1) - (a.kw ?? -1))
  const top = Math.max(1, sorted[0]?.kw ?? 0)
  return (
    <Section title={cursor == null ? '楼栋用电负荷' : clock(cursor) + ' 楼栋负荷'} extra={<More to={more}>能源管理</More>}>
      <div className="sc-ranks">
        {sorted.map((b) => (
          <button key={b.code} className={selected === b.code ? 'picked' : ''} onClick={() => onPick(b.code)}>
            <span>{b.name}</span>
            <div>{b.kw != null && <i style={{ width: Math.max((b.kw / top) * 100, 1) + '%', background: loadTone(b.kw) }} />}</div>
            <b>{num(b.kw, 1)}{b.kw != null && <> <small>kW</small></>}</b>
          </button>
        ))}
        {!sorted.length && <div className="sc-empty">暂无楼栋</div>}
      </div>
    </Section>
  )
}

/** 在线数/总数。没有这类设备显示“—”，一台都没上报过显示“未接入” */
const online = (d) => (d == null || !d.total ? '—' : d.onlineCount == null ? '未接入' : `${num(d.onlineCount)} / ${num(d.total)}`)

/** 本层第一个有读数的环境传感器 */
function Climate({ floorId, devices }) {
  const ids = devices.filter((d) => d.category === 'ENV' && d.displayStatus !== 'OFFLINE').slice(0, 4)
  const { data } = useKept(async () => {
    for (const d of ids) {
      const { points } = await latest(d.id)
      const get = (code) => points.find((p) => p.code === code)?.value ?? null
      if (get('temp_c') != null || get('humidity_pct') != null) return { name: d.name, temp: get('temp_c'), wet: get('humidity_pct') }
    }
    return {}
  }, 60_000, floorId + ids.map((d) => d.id).join())
  return (
    <>
      <span title={data?.name}>环境温度<b>{num(data?.temp, 1)} <small>℃</small></b></span>
      <span title={data?.name}>相对湿度<b>{num(data?.wet, 0)} <small>%</small></b></span>
    </>
  )
}

/** b 是楼栋，f 是楼层，detail 是这一层的房间和设备（没有权限或还没取到是空的） */
export function BuildingPanel({ b, buildings, f, floors, layer, detail, onPick, onFloor, setMode, canInside }) {
  const row = (name, value, unit) => <span>{name}<b>{value}{unit && <> <small>{unit}</small></>}</b></span>
  return (
    <Section title={<>{b.name}{f && <><em>·</em>{f.floorName}</>}</>} kind="sc-floorbox" extra={
      <label className="sc-choose" title="切换楼栋">
        <Icon name="Building2" /><Icon name="ChevronDown" />
        <select value={b.code} aria-label="切换楼栋" onChange={(e) => onPick(e.target.value)}>
          {buildings.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </label>
    }>
      <div className="sc-floorbuttons" style={{ '--cols': Math.min(6, Math.max(1, floors.length)) }}>
        {floors.map((x) => <button key={x.floorId} aria-pressed={x === f} onClick={() => onFloor(x.floorId)}>{x.floorName}</button>)}
      </div>
      <div className="sc-floor-kpis">
        {layer === 'safety' ? (
          <>
            {row('视频在线', online(b.camera))}
            {row('消防在线', online(b.fire))}
            {row('门禁在线', online(b.door))}
            {row('安防消防告警', num(b.byCategory?.filter((c) => isSafety(c.category)).reduce((n, c) => n + c.count, 0)), '条')}
          </>
        ) : layer === 'device' ? (
          <>
            {detail ? <Climate key={f.floorId} floorId={f.floorId} devices={detail.devices} /> : <>{row('环境温度', '—')}{row('相对湿度', '—')}</>}
            {row('本层在线', online(f && { total: f.deviceTotal, onlineCount: f.deviceOnline }))}
            {row('本楼离线', num(b.deviceOffline), '台')}
          </>
        ) : (
          <>
            {row('本层用电', num(f?.kwh, 0), 'kWh')}
            {row('本层负荷', num(f?.kw, 1), 'kW')}
            {row('本层在线', online(f && { total: f.deviceTotal, onlineCount: f.deviceOnline }))}
            {row('本楼告警', num(b.openEventCount), '条')}
          </>
        )}
      </div>
      <div className="sc-floor-actions">
        <button onClick={() => setMode('layers')}><Icon name="Layers3" />楼层分解</button>
        {canInside && <button onClick={() => setMode('inside')}><Icon name="Scan" />室内剖视</button>}
      </div>
    </Section>
  )
}

/** zones：[{ zone, total, free }]，停车系统没接通时是空的 */
export function ParkingPanel({ access, zones, zone, onZone, more }) {
  return (
    <Section title="停车场分区" extra={<More to={more}>通行管理</More>}>
      {!zones ? <div className="sc-empty">{access ? '停车系统未接入' : '—'}</div> : (
        <div className="sc-parking">
          <strong>{num(access.spaceFree)} <small>空余车位 / {num(access.spaceTotal)}</small></strong>
          {zones.map((z) => (
            <button key={z.zone} disabled={!onZone} aria-pressed={zone === z.zone} onClick={() => onZone(zone === z.zone ? null : z.zone)}>
              {z.zone} 区 <meter min={0} max={z.total} value={z.total - z.free} />空余 {num(z.free)}
            </button>
          ))}
        </div>
      )}
    </Section>
  )
}

/** 一个分区的车位图 */
export function ParkingMap({ zones, zone, setZone }) {
  const { data, error } = useKept(parkingSpaces, 30_000)
  const [picked, setPicked] = useState(null)
  const spaces = data?.filter((s) => s.zone === zone)
  const spot = spaces?.find((s) => s.id === picked)
  const words = (s) => [s.spaceNo, s.statusText, s.hasCharger && '充电车位'].filter(Boolean).join(' · ')
  return (
    <div className="sc-lot">
      <header>
        <Icon name="CircleParking" />
        <div className="sc-lot-nav">{zones.map((z) => <button key={z.zone} aria-pressed={z.zone === zone} onClick={() => setZone(z.zone)}>{z.zone} 区</button>)}</div>
        <button onClick={() => setZone(null)}><Icon name="X" />关闭</button>
      </header>
      {spaces ? (
        <div className="sc-spaces">
          {spaces.map((s) => (
            <button key={s.id} title={words(s)} aria-label={words(s)} aria-pressed={s.id === picked} onClick={() => setPicked(s.id)}
              className={s.status === 'FREE' ? '' : 'occupied'}>{s.spaceNo.replace(/^\D+0*/, '')}</button>
          ))}
        </div>
      ) : <Empty text={error ? error.message : '加载中…'} />}
      <footer><span>空闲</span><span>占用或已预约</span><b>{spot && words(spot)}</b></footer>
    </div>
  )
}

/** 第一次点在图上定位，已经定位的再点进事件 */
export function Events({ title, items, total, current, onLocate, canOpen }) {
  const today = dateTime(Date.now()).slice(0, 10)
  const when = (t) => {
    const s = dateTime(t)
    return s.startsWith(today) ? s.slice(11) : s.slice(5, 16)
  }
  return (
    <Section title={<>{title}{total != null && <small>{total}</small>}</>} extra={<More to={canOpen && '#/events'}>全部</More>}>
      <div className="sc-alerts">
        {items?.map((e) => {
          const on = current === e.id
          const tone = ['PENDING_REVIEW', 'PENDING_ARCHIVE'].includes(e.status) ? GOOD : levelTone(e.level)
          return (
            <button key={e.id} className={on ? 'on' : ''} aria-pressed={on} style={{ '--tone': tone }}
              title={on && canOpen ? '查看事件' : '在图上定位'} onClick={() => (on && canOpen ? go('#/events/pending/' + e.id) : onLocate(e))}>
              <i><Icon name={EVENT_ICON[e.category] || 'Bell'} /></i>
              <div><b>{e.title}</b><span>{e.place && <em>{e.place}</em>}<time>{e.place && ' · '}{when(e.occurredAt)}</time></span></div>
              <small>{on && canOpen ? <>查看事件<Icon name="ChevronRight" /></> : e.statusText}</small>
            </button>
          )
        })}
        {!items?.length && <div className="sc-empty">{items ? '没有待处理告警' : '—'}</div>}
      </div>
    </Section>
  )
}
