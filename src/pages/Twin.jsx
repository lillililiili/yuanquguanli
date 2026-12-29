import { useMemo, useState } from 'react'
import IsoCampus, { ParkBuilding, parkSpots } from '../components/IsoCampus'
import FloorOverview, { floorReadings } from '../components/FloorOverview'
import Icon from '../components/Icon'
import Chart, { C } from '../components/Chart'
import { Card, AiBadge } from '../components/common'
import { BUILDINGS, BUILDING_BY_ID, PARK_NAME, getFloorPlan } from '../data/park'
import { useStore, activeEvents, go, useTick, bld, kpis } from '../store'
import '../floor.css'

export default function Twin({ params }) {
  const [bid, f, dev] = params
  const b = BUILDING_BY_ID[bid]
  const floor = b && Number.isInteger(+f) && +f >= 1 && +f <= b.floors ? +f : null
  const crumbs = [[PARK_NAME, '#/twin']]
  if (b) crumbs.push([b.name, `#/twin/${b.id}`])
  if (b && floor) crumbs.push([b.floors === 1 ? '室内' : `${floor}F`, `#/twin/${b.id}/${floor}`])
  return (
    <div className="page" style={{ gridTemplateRows: 'auto 1fr', height: '100%' }}>
      <div className="card" style={{ padding: '10px 16px', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="Box" size={18} color="#0a8f80" />
        <b>数字孪生</b>
        <span className="muted" style={{ margin: '0 6px' }}>
          |
        </span>
        {crumbs.map(([n, h], i) => (
          <span key={h} className="row" style={{ gap: 6 }}>
            {i > 0 && <Icon name="ChevronRight" size={14} color="#8a9a98" />}
            <a
              href={h}
              style={{
                color: i === crumbs.length - 1 ? 'var(--sg-600)' : 'var(--t2)',
                fontWeight: i === crumbs.length - 1 ? 700 : 400,
                textDecoration: 'none',
              }}
            >
              {n}
            </a>
          </span>
        ))}
        <div style={{ marginLeft: 'auto' }} className="row">
          <span className="muted" style={{ fontSize: 12 }}>
            园区 › 建筑 › 楼层 › 设备
          </span>
          {BUILDINGS.map((x) => (
            <button key={x.id} className={'btn sm ' + (bid === x.id ? 'pri' : '')} onClick={() => go('#/twin/' + x.id)}>
              {x.short}
            </button>
          ))}
        </div>
      </div>
      {!b ? (
        <ParkLevel />
      ) : !floor ? (
        <BuildingLevel key={b.id} b={b} />
      ) : (
        <FloorOverview key={[b.id, floor, dev].join('/')} b={b} floor={floor} devId={dev} />
      )}
    </div>
  )
}

function ParkLevel() {
  const s = useStore()
  const sec = useTick(5000)
  const counts = kpis(s, sec)
  const act = activeEvents(s).filter((e) => e.step < 4)
  const [layer, setLayer] = useState('all')
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: 14, minHeight: 0 }}>
      <div className="card park-stage" style={{ padding: 0, overflow: 'hidden', minHeight: 560 }}>
        <IsoCampus
          layer={layer}
          setLayer={setLayer}
          twin
          onSelect={(id) => go(BUILDING_BY_ID[id] ? '#/twin/' + id : '#/access')}
        />
      </div>
      <Card title="建筑运行一览" sub="点击查看楼层" bodyStyle={{ overflow: 'auto' }}>
        {BUILDINGS.map((b) => {
          const ev = act.filter((e) => e.loc?.b === b.id)
          const bs = bld(b.id, s, sec)
          const kw = bs.kw
          return (
            <div
              key={b.id}
              data-building={b.id}
              className="al"
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  go('#/twin/' + b.id)
                }
              }}
              style={{ alignItems: 'center' }}
              onClick={() => go('#/twin/' + b.id)}
            >
              <div className="ico" style={{ background: 'var(--sg-100)', color: 'var(--sg-600)', borderRadius: 10 }}>
                <Icon name={parkSpots[b.id][3]} size={18} />
              </div>
              <div className="grow">
                <div className="t">
                  {b.name}
                  {ev.length > 0 && <span className={'tag l-' + ev[0].level}>{ev.length} 告警</span>}
                </div>
                <div className="p">
                  {b.floors} 层 · {b.area.toLocaleString()} ㎡ · 在楼 {bs.people} 人
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <b className="num" style={{ fontSize: 16 }}>
                  {kw}
                </b>
                <span className="muted" style={{ fontSize: 11 }}>
                  {' '}
                  kW
                </span>
                <div className="muted" style={{ fontSize: 11 }}>
                  实时负荷
                </div>
              </div>
            </div>
          )
        })}
        <div className="hr" />
        <div className="muted" style={{ fontSize: 12, lineHeight: 1.7 }}>
          {BUILDINGS.length} 栋建筑 · {counts.devices.toLocaleString()} 台设备 · 186 路视频点位
        </div>
      </Card>
    </div>
  )
}

function BuildingLevel({ b }) {
  const s = useStore()
  const seconds = useTick(5000)
  const building = bld(b.id, s, seconds)
  const act = activeEvents(s).filter((e) => e.step < 4 && e.loc?.b === b.id)
  const alarmFloors = Object.fromEntries(act.map((e) => [e.loc.f, e.level]))
  const [hover, setHover] = useState(null)
  const intensity = building.kwh / b.area
  const parkAverage = kpis(s, seconds).kwh / BUILDINGS.reduce((total, item) => total + item.area, 0)
  const diff = Math.round((intensity / parkAverage - 1) * 100)
  const floors = Array.from({ length: b.floors }, (_, i) => b.floors - i)
  const SP = b.floors > 8 ? 34 : b.floors > 4 ? 46 : 64
  const opt = useMemo(() => {
    const data = floorReadings(b, building).map(({ kwh }, i) => ({
      value: kwh,
      itemStyle: { color: alarmFloors[i + 1] ? C.orange : C.sg2, borderRadius: [3, 3, 0, 0] },
    }))
    return {
      grid: { left: 40, right: 10, top: 20, bottom: 24 },
      tooltip: C.tip,
      xAxis: { type: 'category', data: Array.from({ length: b.floors }, (_, i) => `${i + 1}F`), ...C.axis },
      yAxis: { type: 'value', ...C.axis, name: 'kWh' },
      series: [
        {
          type: 'bar',
          barWidth: '46%',
          barMaxWidth: 34,
          label: { show: true, position: 'top', color: '#36596a', fontSize: 11 },
          data,
        },
      ],
    }
  }, [b.id, building.kwh, Object.keys(alarmFloors).join(',')])
  const devCount = useMemo(
    () => floors.reduce((sum, floor) => sum + getFloorPlan(b.id, floor).devices.length, 0),
    [b.id],
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 440px', gap: 14, minHeight: 0 }}>
      <ParkBuilding b={b} alarms={act}>
        <svg viewBox={`-330 -40 790 ${b.floors * SP + 200}`} style={{ flex: 1, width: '100%', minHeight: 0 }}>
          {floors.map((f, i) => {
            const y = i * SP,
              h = hover === f
            const lv = alarmFloors[f]
            const col = lv === '紧急' ? '#e5484d' : lv ? '#f08c2e' : '#22a596'
            const dx = h ? -8 : 0
            return (
              <g
                key={f}
                role="button"
                tabIndex={0}
                aria-label={b.floors === 1 ? '查看室内' : '查看' + f + '层'}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    go('#/twin/' + b.id + '/' + f)
                  }
                }}
                style={{ cursor: 'pointer' }}
                onFocus={() => setHover(f)}
                onBlur={() => setHover(null)}
                onMouseEnter={() => setHover(f)}
                onMouseLeave={() => setHover(null)}
                onClick={() => go(`#/twin/${b.id}/${f}`)}
              >
                {/* 透视楼板在图上互相覆盖，点击区按楼层标签等距分隔。 */}
                <rect
                  x="-220"
                  y={i === 0 ? y : y + 60 - SP / 2}
                  width="660"
                  height={SP + (i === 0 ? 60 - SP / 2 : 0) + (i === floors.length - 1 ? 68 - SP / 2 : 0)}
                  fill="transparent"
                />
                <g
                  pointerEvents="none"
                  style={{ transition: 'transform .2s' }}
                  transform={`translate(${dx},${h ? -6 : 0})`}
                >
                  <polygon
                    points={`0,${y} 220,${y + 60} 0,${y + 120} -220,${y + 60}`}
                    fill={lv ? col + '30' : h ? '#c9efe8' : 'rgba(255,255,255,.75)'}
                    stroke={lv ? col : h ? '#0a8f80' : '#9cc9c1'}
                    strokeWidth={lv || h ? 2 : 1}
                  />
                  <polygon
                    points={`-220,${y + 60} 0,${y + 120} 0,${y + 128} -220,${y + 68}`}
                    fill={lv ? col + '60' : '#b6d4cf'}
                  />
                  <polygon
                    points={`220,${y + 60} 0,${y + 120} 0,${y + 128} 220,${y + 68}`}
                    fill={lv ? col + '80' : '#9fc4be'}
                  />
                  {(h || lv) && (
                    <g>
                      {Array.from({ length: 5 }).map((_, k) => (
                        <line
                          key={k}
                          x1={-160 + k * 70}
                          y1={y + 60}
                          x2={-90 + k * 70}
                          y2={y + 60}
                          stroke={col}
                          strokeOpacity=".25"
                        />
                      ))}
                    </g>
                  )}
                </g>
                <text x="240" y={y + 66} fontSize="15" fontWeight="700" fill={lv ? col : '#00685e'}>
                  {b.floors === 1 ? '室内' : f + 'F'}
                </text>
                {lv && (
                  <g transform={`translate(${-20},${y + 54})`}>
                    <circle r="9" fill={col} className="pulse" />
                    <circle r="6" fill={col} stroke="#fff" strokeWidth="2" />
                  </g>
                )}
                {lv && (
                  <text x="279" y={y + 66} fontSize="13" fill={col} fontWeight="700">
                    ⚠ {act.find((e) => e.loc.f === f)?.title}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </ParkBuilding>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0 }}>
        <Card title="建筑档案">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
            {[
              ['楼层', b.floors, '层'],
              ['建筑面积', b.area.toLocaleString(), '㎡'],
              ['在楼人数', building.people, '人'],
              ['楼层设备', devCount, '台'],
              ['今日用电', building.kwh.toLocaleString(), 'kWh'],
              ['活动告警', act.length, '条'],
            ].map(([l, v, u]) => (
              <div key={l} style={{ background: '#f6f9f8', borderRadius: 8, padding: '8px 10px' }}>
                <div className="muted" style={{ fontSize: 12 }}>
                  {l}
                </div>
                <b className="num" style={{ fontSize: 19 }}>
                  {v}
                </b>
                <small className="muted"> {u}</small>
              </div>
            ))}
          </div>
        </Card>
        <Card title="分层能耗（今日）" sub="按楼层权重分摊">
          <div style={{ height: 160 }}>
            <Chart option={opt} />
          </div>
        </Card>
        <Card title="AI 建筑洞察" right={<AiBadge />}>
          <div style={{ fontSize: 13, lineHeight: 1.8 }}>
            {act.length ? (
              act.map((e) => (
                <div
                  key={e.id}
                  className="row"
                  style={{ alignItems: 'flex-start', cursor: 'pointer' }}
                  onClick={() => go(`#/twin/${b.id}/${e.loc.f}/${e.loc.dev}`)}
                >
                  <Icon name="TriangleAlert" size={15} color="#e5484d" style={{ marginTop: 4 }} />
                  <span>
                    <b>{e.title}</b>（{b.floors === 1 ? '室内' : e.loc.f + 'F'}）
                    {e.metric && e.metric.label + ' ' + e.metric.value}　
                    <a style={{ color: 'var(--sg-600)' }}>定位 →</a>
                  </span>
                </div>
              ))
            ) : (
              <div className="row">
                <Icon name="ShieldCheck" size={15} color="#0a8f80" />
                当前建筑无待处置告警。
              </div>
            )}
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Icon name="Leaf" size={15} color="#0a8f80" style={{ marginTop: 4 }} />
              <span>
                今日单位面积用电 {intensity.toFixed(3)} kWh/㎡，
                {diff === 0 ? '与园区均值持平' : `比园区均值${diff > 0 ? '高' : '低'} ${Math.abs(diff)}%`}。
              </span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
