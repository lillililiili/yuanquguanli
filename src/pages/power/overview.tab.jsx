import { useEffect, useMemo, useRef, useState } from 'react'
import './Power.css'
import { listStoragePlans, powerCurve, powerQuality, powerRealtime, powerSummary, powerTopology } from '../../api/power'
import { subscribe } from '../../api/push'
import { can, useSession } from '../../session'
import { dateTime, num } from '../../format'
import { Bar, Card, Empty, ErrorBox, Loading, Seg, usePolling } from '../../components/base'
import Chart, { C, grad } from '../../components/Chart'
import KpiCard from './KpiCard'
import NodeDetail from './NodeDetail'
import OneLine, { withUnit } from './OneLine'
import StoragePlans, { today } from './StoragePlans'
import { useLoad } from './useLoad'

export const meta = { page: 'power', tab: 'overview', name: '供配电', order: 10, need: 'power:view' }

const MINUTE = 60_000

export default function Power() {
  const { permissions } = useSession()
  const [planDate, setPlanDate] = useState(today)
  const [picked, setPicked] = useState(null)
  const topology = useLoad(powerTopology)
  const live = useLoad(() => Promise.all([powerSummary(), powerRealtime()]).then(([sum, now]) => ({ sum, now: now.items })))
  const plans = useLoad(() => listStoragePlans({ date: planDate, pageSize: 100 }), [planDate])

  const wait = useRef(null)
  useEffect(() => {
    // 几个网关的读数前后脚到，攒 1 秒只取一次
    const refresh = () => {
      if (!wait.current && !document.hidden) {
        wait.current = setTimeout(() => {
          wait.current = null
          live.reload()
        }, 1000)
      }
    }
    const stop = subscribe('power', (m) => (m.type === 'plan' ? plans.reload() : refresh()), () => {
      live.reload()
      plans.reload()
    })
    return () => {
      clearTimeout(wait.current)
      wait.current = null
      stop()
    }
  }, [live.reload, plans.reload])
  // 设备全断了就不会有推送，也要让旧数变成横线
  usePolling(live.reload, MINUTE)

  const nodes = topology.data?.nodes || []
  const sum = live.data?.sum
  const now = live.data?.now || []
  const trs = nodes.filter((n) => n.type === 'TRANSFORMER').sort((a, b) => a.code.localeCompare(b.code))
  const rates = trs.map((t) => num(now.find((r) => r.nodeId === t.id)?.loadRatePct, 1))
  const broken = topology.error || live.error
  const retry = () => {
    topology.reload()
    live.reload()
  }
  return (
    <div className="page pw-page">
      <div className="kpis pw-kpis">
        <KpiCard icon="Zap" grad="linear-gradient(135deg,#6aa8ff,#3c6fe8)" label="关口功率因数" value={num(sum?.powerFactor, 3)} />
        <KpiCard icon="Gauge" grad="linear-gradient(135deg,#3fd3a0,#0a9f7c)" unit="%"
          label={'变压器负载率 ' + trs.map((t) => t.name.replace('变压器', '')).join(' / ')} value={rates.join(' / ') || '—'}
          sub={trs.some((t) => t.ratedCapacityKva == null) && '额定容量还没填'} />
        <KpiCard icon="Sun" grad="linear-gradient(135deg,#ffc96b,#f59e0b)" label="光伏今日发电" value={num(sum?.pvTodayKwh, 1)} unit="kWh" />
        <KpiCard icon="BatteryCharging" grad="linear-gradient(135deg,#a48bff,#6b5ce7)" label="储能可放电量"
          value={num(sum?.storageAvailableKwh, 1)} unit="kWh" />
      </div>
      <div className="pw-main">
        <Card title="一次主接线图" sub={sum?.dataAt ? '更新于 ' + dateTime(sum.dataAt) : ''} right={<Legend />}>
          {broken ? <ErrorBox error={broken} onRetry={retry} />
            : <Loading on={!topology.data || !live.data} style={{ height: '100%' }}>
              {topology.data && (nodes.length
                ? <OneLine topology={topology.data} realtime={now} onPick={setPicked} />
                : <Empty text="还没有接线图" />)}
            </Loading>}
        </Card>
        <Card title="光储协同调度" bodyStyle={{ display: 'flex', flexDirection: 'column' }}
          right={<input className="inp pw-date" type="date" aria-label="计划日期" value={planDate} required
            onChange={(e) => e.target.value && setPlanDate(e.target.value)} />}>
          <div className="pw-now">
            <div><span>园区负荷</span><b className="num">{withUnit(sum?.loadKw, 1, 'kW')}</b></div>
            <div><span>光伏占负荷</span><b className="num pv">
              {withUnit(sum?.loadKw > 0 && sum.pvKw != null ? (sum.pvKw / sum.loadKw) * 100 : null, 1, '%')}</b></div>
          </div>
          <StoragePlans list={plans} storages={nodes.filter((n) => n.type === 'STORAGE')} control={can(permissions, 'device:control')}
            onDay={setPlanDate} />
        </Card>
      </div>
      <div className="pw-bottom">
        <Curve />
        <Quality topology={topology} />
      </div>
      {picked && <NodeDetail node={picked} live={now.find((r) => r.nodeId === picked.id)} onClose={() => setPicked(null)} />}
    </div>
  )
}

const Legend = () => (
  <span className="pw-legend">
    <i className="closed" />合闸<i className="open" />分闸<i className="unknown" />未知
  </span>
)

function Curve() {
  const [date, setDate] = useState(today)
  const { data, error, reload } = useLoad(() => powerCurve(date), [date])
  usePolling(async () => {
    if (date === today()) await reload()
  }, MINUTE * 5)
  const option = useMemo(() => {
    if (!data) return null
    const start = new Date(data.date + 'T00:00:00+08:00').getTime()
    const line = (name, key, color, area) => ({
      name, type: 'line', symbol: 'none', lineStyle: { color, width: 2 }, itemStyle: { color },
      areaStyle: area && { color: grad(color, 0.15) }, data: data.items.map((i) => [i.time, i[key]]),
    })
    return {
      grid: { left: 48, right: 14, top: 34, bottom: 24 },
      tooltip: {
        ...C.tip,
        formatter: (ps) => [dateTime(ps[0].value[0]).slice(11, 16),
          ...ps.map((p) => `${p.marker}${p.seriesName} ${withUnit(p.value[1], 1, 'kW')}`)].join('<br/>'),
      },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 6, textStyle: { fontSize: 11 } },
      xAxis: { type: 'time', min: start, max: start + 24 * 60 * MINUTE, ...C.axis, splitLine: { show: false },
        axisLabel: { ...C.axis.axisLabel, formatter: (v) => dateTime(v).slice(11, 16) } },
      yAxis: { type: 'value', name: 'kW', ...C.axis },
      series: [
        line('园区负荷', 'loadKw', C.sg2, true), line('关口取电', 'gridKw', C.blue),
        line('光伏', 'pvKw', C.orange, true), line('储能（放电为正）', 'storageKw', C.purple),
      ],
    }
  }, [data])
  return (
    <Card title="功率曲线" right={<input className="inp pw-date" type="date" aria-label="曲线日期" value={date} max={today()} required
      onChange={(e) => e.target.value && setDate(e.target.value)} />}>
      {error ? <ErrorBox error={error} onRetry={reload} />
        : data && !data.items.some((i) => [i.loadKw, i.gridKw, i.pvKw, i.storageKw].some((v) => v != null)) ? <Empty />
          : <Loading on={!data} style={{ height: '100%' }}>{option && <Chart option={option} />}</Loading>}
    </Card>
  )
}

/** 国标限值：GB/T 12325 电压偏差、GB/T 15945 频率、GB/T 15543 不平衡度、GB/T 14549 谐波（10kV 4%，0.4kV 5%） */
function limits(q, level) {
  const rated = parseFloat(level) || null
  const deviation = q?.voltageKv != null && rated ? ((q.voltageKv - rated) / rated) * 100 : null
  return [
    ['电压偏差', withUnit(deviation, 2, '%'), deviation, 7, '±7%'],
    ['频率', withUnit(q?.frequencyHz, 2, 'Hz'), q?.frequencyHz == null ? null : q.frequencyHz - 50, 0.2, '±0.2 Hz'],
    ['三相不平衡度', withUnit(q?.unbalancePct, 2, '%'), q?.unbalancePct, 2, '2%'],
    ['电压总谐波畸变率', withUnit(q?.thduPct, 2, '%'), q?.thduPct, rated >= 6 ? 4 : 5, rated >= 6 ? '4%' : '5%'],
  ]
}

function Quality({ topology }) {
  const meters = topology.data?.nodes.filter((n) => n.type === 'METER')
  const [chosen, setChosen] = useState(null)
  const meter = meters?.find((m) => m.id === chosen) || meters?.[0]
  const { data, error, reload } = useLoad(() => (meter ? powerQuality(meter.id) : Promise.resolve(null)), [meter?.id])
  usePolling(reload, MINUTE * 5)
  const last = data?.latest
  return (
    <Card title="电能质量" sub={last ? dateTime(last.measuredAt) + ' 起 10 分钟平均' : ''}
      right={meters?.length > 1 && <Seg items={meters.map((m) => [m.id, m.name])} value={meter.id} onChange={setChosen} />}>
      {topology.error ? <ErrorBox error={topology.error} onRetry={topology.reload} />
        : error ? <ErrorBox error={error} onRetry={reload} /> : !last ? <Empty /> : limits(last, meter.voltageLevel).map(([name, value, x, max, limit]) => (
        <div key={name} className="pw-quality">
          <span>{name}</span>
          <b className={'num' + (x != null && Math.abs(x) > max ? ' over' : '')}>{value}</b>
          <Bar v={x == null ? 0 : (Math.abs(x) / max) * 100} color={x != null && Math.abs(x) > max ? 'var(--red)' : undefined} />
          <span className="muted">限值 {limit}</span>
        </div>
      ))}
    </Card>
  )
}
