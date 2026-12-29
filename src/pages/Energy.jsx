import { useMemo } from 'react'
import '../components/LoadTrend.css'
import './Energy.css'
import { Card, Kpi, AiBadge, Bar } from '../components/common'
import Chart, { C } from '../components/Chart'
import { loadOption, historySeries, sectionColors } from '../components/LoadTrend'
import Icon from '../components/Icon'
import { useStore, useTick, kpis, bld, actions } from '../store'
import { BUILDINGS } from '../data/park'
import {
  BATTERY_MWH,
  BATTERY_SOC,
  PV_KWH,
  CARBON_FACTOR,
  LIMIT,
  PLAN_SAVINGS,
  SECTIONS,
  PERCENTAGES,
  REDUCTION,
  splitTotal,
  splitRows,
  hourlyUse,
  trendText,
  minuteText,
} from '../data/energy'

const fmt = (v, d = 1) => Number(v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })
const MEASURES = [
  {
    name: '空调分区错峰',
    text: '错开机组启动时段，按区域使用情况调整温度设定。',
    sys: '楼宇自控',
    icon: 'Thermometer',
  },
  {
    name: '公共区域调光',
    text: '按照度调整走廊和大厅照明，关闭空闲会议室照明。',
    sys: '智能照明',
    icon: 'Lightbulb',
  },
  {
    name: '储能削峰',
    text: '优先覆盖预测高负荷时段，按可用容量安排放电。',
    sys: '储能 PCS',
    icon: 'BatteryCharging',
  },
]

// 只收紧能源页的视窗，综合态势、助手及指标详情沿用各自的时间范围。
function forecastOption(k, adopted) {
  const option = loadOption(k, adopted, 'today', 'energy')
  const ticks = option.xAxis.data
  const first = ticks.indexOf(minuteText(k.minute - 240))
  const last = ticks.indexOf(minuteText(k.end))
  const now = minuteText(k.minute)
  const end = minuteText(k.end)
  const currentColor = '#007e72'
  const forecastColor = adopted ? C.sg : '#7856d9'
  const remaining = k.end - k.peakMinute
  // 允许时间轴在跨过整点时平滑地随业务时钟移动。
  option.xAxis.data = ticks.slice(first, last + 1)
  option.xAxis.axisLabel = {
    color: '#617987',
    fontSize: 12,
    margin: 12,
    hideOverlap: true,
    interval: (i) => i % 30 === 0 && (last - first - i >= 21 || last - first === i),
    showMinLabel: true,
    showMaxLabel: true,
  }
  option.grid = { left: 51, right: 23, top: 44, bottom: 29 }
  option.legend.itemGap = 20
  option.legend.textStyle = { fontSize: 13, color: '#425d70' }
  const values = []
  option.series.forEach((serie, i) => {
    serie.data = serie.data.slice(first, last + 1)
    serie.data.forEach((v) => {
      if (v !== null) values.push(v)
    })
    serie.lineStyle.width = i === 0 ? 2.8 : 2.4
    if (!serie.markPoint) return
    const mark = serie.markPoint
    const lower = adopted && i === option.series.length - 1
    const value = lower ? k.projected : k.baseline
    mark.data[0].value = (adopted ? (lower ? '优化后 ' : '原方案 ') : '峰值 ') + fmt(value)
    mark.symbolSize = [94, 25]
    mark.symbolOffset = [remaining < 20 ? -38 : 0, lower ? 23 : -22]
    mark.label = { fontSize: 12, color: '#fff', fontWeight: 600 }
  })
  const min = Math.max(0, Math.floor((Math.min(...values) - 58) / 50) * 50)
  const max = Math.ceil((Math.max(...values, LIMIT) + 62) / 50) * 50
  Object.assign(option.yAxis, {
    min,
    max,
    interval: max - min > 520 ? 150 : max - min > 340 ? 100 : 50,
    nameTextStyle: { fontSize: 12, color: '#617987' },
    axisLabel: { fontSize: 12, color: '#617987' },
  })
  const actual = option.series[0]
  actual.markArea = {
    silent: true,
    itemStyle: { color: adopted ? 'rgba(0,135,121,.06)' : 'rgba(122,89,241,.055)' },
    data: [[{ xAxis: now }, { xAxis: end }]],
  }
  actual.markLine.data[0].label.fontSize = 12
  actual.markLine.data.push({
    xAxis: now,
    label: { show: false },
    lineStyle: { color: forecastColor, type: 'dashed', opacity: 0.55 },
  })
  actual.markPoint = {
    symbol: 'circle',
    symbolSize: 11,
    itemStyle: {
      color: currentColor,
      borderColor: '#fff',
      borderWidth: 2,
      shadowColor: '#005b5844',
      shadowBlur: 5,
    },
    label: {
      show: true,
      position: 'left',
      distance: 10,
      formatter: '当前 ' + now,
      color: currentColor,
      fontSize: 12,
      backgroundColor: '#f0faf8',
      borderRadius: 4,
      padding: [4, 7],
      fontWeight: 600,
    },
    data: [{ coord: [now, k.load], value: k.load }],
  }
  return option
}

function ForecastStats({ k }) {
  const delta = k.peak - k.load
  const excess = k.peak - LIMIT
  return (
    <div className="en-stats">
      <div>
        <span>预计峰值时刻</span>
        <strong>{k.peakTime}</strong>
      </div>
      <div>
        <span>预测峰值</span>
        <strong>
          {fmt(k.peak)} <small>kW</small>
        </strong>
      </div>
      <div>
        <span>较当前负荷</span>
        <strong>
          {delta > 0 ? '+' : ''}
          {fmt(delta)} <small>kW</small>
        </strong>
      </div>
      <div className={excess > 0 ? 'en-risk' : 'en-safe'}>
        <span>{excess > 0 ? '预计超限' : '预计余量'}</span>
        <strong>
          {fmt(Math.abs(excess))} <small>kW</small>
        </strong>
      </div>
    </div>
  )
}

function sectionOption(minute) {
  const hours = hourlyUse(minute)
  return {
    tooltip: { ...C.tip, confine: true, valueFormatter: (v) => v.toFixed(1) + ' kWh' },
    grid: { left: 40, right: 6, top: 54, bottom: 22 },
    legend: {
      left: 0,
      top: 0,
      textStyle: { fontSize: 12, color: '#4d5f5d' },
      itemWidth: 10,
      itemHeight: 8,
      itemGap: 7,
    },
    xAxis: { type: 'category', data: hours.map((_, h) => minuteText(h * 60)), ...C.axis },
    yAxis: { type: 'value', ...C.axis },
    series: SECTIONS.map((name, i) => ({
      name,
      type: 'bar',
      stack: 'electricity',
      barMaxWidth: 22,
      itemStyle: { color: sectionColors[i] },
      data: hours.map((row) => row[i]),
    })),
  }
}

function flowOption(s, k) {
  const total = Math.round(k.kwh * 10)
  const solar = Math.min(PV_KWH * 10, total)
  const buildings = BUILDINGS.map((b) => bld(b.id, s, k.minute * 60).kwh)
  const byBuilding = splitTotal(total, buildings)
  const sources = splitRows(byBuilding, [total - solar, solar])
  const uses = splitRows(byBuilding, PERCENTAGES)
  const target = ['空调', '照明', '动力', '机房及其他']
  const links = []
  const add = (source, target, v) => {
    if (v > 0) links.push({ source, target, value: v / 10 })
  }
  BUILDINGS.forEach((b, i) => {
    add('市电', b.short, sources[i][0])
    add('光伏', b.short, sources[i][1])
    uses[i].forEach((v, j) => add(b.short, target[j], v))
  })
  return {
    animation: false,
    tooltip: { ...C.tip, trigger: 'item', confine: true, valueFormatter: (v) => fmt(v) + ' kWh' },
    series: [
      {
        type: 'sankey',
        left: 4,
        right: 80,
        top: 8,
        bottom: 8,
        nodeWidth: 11,
        nodeGap: 17,
        emphasis: { focus: 'adjacency' },
        lineStyle: { color: 'gradient', opacity: 0.35, curveness: 0.5 },
        label: { fontSize: 12, color: '#1d2b2a' },
        data: [
          { name: '市电', itemStyle: { color: C.sg } },
          { name: '光伏', itemStyle: { color: C.orange } },
          ...BUILDINGS.map((b) => ({ name: b.short, itemStyle: { color: C.blue } })),
          ...target.map((name, i) => ({ name, itemStyle: { color: sectionColors[i] } })),
        ],
        links,
      },
    ],
  }
}

function carbonOption(minute) {
  const days = historySeries(7, minute)
  return {
    grid: { left: 36, right: 10, top: 40, bottom: 22 },
    tooltip: { ...C.tip, confine: true },
    legend: { top: 0, right: 0, textStyle: { fontSize: 12 }, itemWidth: 10, itemHeight: 8 },
    xAxis: { type: 'category', data: days.map((d) => d.day), ...C.axis },
    yAxis: { type: 'value', ...C.axis, name: 'tCO₂' },
    series: [
      {
        name: '碳排估算',
        type: 'bar',
        barMaxWidth: 25,
        data: days.map((d) => +((d.kwh * CARBON_FACTOR) / 1000).toFixed(2)),
        itemStyle: { color: C.sg2, borderRadius: [3, 3, 0, 0] },
      },
      {
        name: '每日目标',
        type: 'line',
        data: days.map((d) => (d.weekend ? 8 : 12.2)),
        symbol: 'none',
        itemStyle: { color: C.orange },
        lineStyle: { color: C.orange, type: 'dashed' },
      },
    ],
  }
}

export default function Energy() {
  const s = useStore()
  const sec = useTick(5000)
  const k = kpis(s, sec)
  const st = s.energy.strategy
  const fc = useMemo(() => forecastOption(k, st), [k.minute, st])
  const sub = useMemo(() => sectionOption(k.minute), [k.minute])
  const sankey = useMemo(() => flowOption(s, k), [k.minute])
  const carbon = useMemo(() => carbonOption(k.minute), [k.minute])
  const byUse = splitTotal(Math.round(k.kwh * 10), PERCENTAGES)
  const reductions = splitTotal(Math.round((k.baseline - k.projected) * 10), REDUCTION)
  const over = k.baseline > LIMIT
  const sum = byUse.reduce((a, b) => a + b, 0) / 10
  const diff = Math.abs(k.kwh - sum)
  const byHour = sub.xAxis.data
    .slice(0, Math.floor(k.minute / 60))
    .map((_, i) => sub.series.reduce((total, part) => total + part.data[i], 0))
  const bestHour = byHour.indexOf(Math.max(...byHour))
  return (
    <div className="page energy-page">
      <div className="kpis" style={{ gridTemplateColumns: 'repeat(6,minmax(0,1fr))' }}>
        <Kpi
          icon="Activity"
          grad="linear-gradient(135deg,#6aa8ff,#3c6fe8)"
          label="实时负荷"
          value={fmt(k.load)}
          unit="kW"
          sub={
            <>
              预测峰值{' '}
              <b className="num" style={{ color: k.peak > LIMIT ? 'var(--red)' : 'var(--sg-600)' }}>
                {fmt(k.peak)}
              </b>{' '}
              kW
            </>
          }
        />
        <Kpi
          icon="Zap"
          grad="linear-gradient(135deg,#3fd3a0,#0a9f7c)"
          label="今日用电量"
          value={fmt(k.kwh)}
          unit="kWh"
          sub={'较昨日同期 ' + trendText(k.deltaKwh)}
        />
        <Kpi
          icon="Leaf"
          grad="linear-gradient(135deg,#8ee08a,#2fb36a)"
          label="今日碳排放"
          value={fmt(k.carbon, 2)}
          unit="tCO₂"
          sub={`因子 ${CARBON_FACTOR} kgCO₂/kWh`}
        />
        <Kpi
          icon="Sun"
          grad="linear-gradient(135deg,#ffc96b,#f59e0b)"
          label="光伏发电"
          value={fmt(PV_KWH)}
          unit="kWh"
          sub={`供能占比 ${fmt((PV_KWH / k.kwh) * 100)}%`}
        />
        <Kpi
          icon="BatteryCharging"
          grad="linear-gradient(135deg,#a48bff,#6b5ce7)"
          label="储能 SOC"
          value={BATTERY_SOC}
          unit="%"
          sub={`待命 · ${BATTERY_MWH} MWh`}
        />
        <Kpi
          icon="Leaf"
          grad="linear-gradient(135deg,#3fd3c0,#0a8f80)"
          label="节电量估算"
          value={fmt(s.energy.savedKwh, 0)}
          unit="kWh"
          sub={
            <>
              折合减碳 <b className="num">{fmt(s.energy.savedKwh * CARBON_FACTOR, 0)}</b> kg
            </>
          }
        />
      </div>
      <div className="en-main">
        <Card
          title="分钟级负荷预测"
          sub={`预测时段 ${minuteText(k.minute)} – ${minuteText(k.end)}`}
          right={<AiBadge>负荷分析</AiBadge>}
          id="en-forecast"
        >
          <div className="en-plot">
            <Chart option={fc} />
          </div>
          <ForecastStats k={k} />
        </Card>
        <div className="card glow" id="en-strategy">
          <div className="row">
            <span className="ai-title">
              <Icon name="Wand2" size={20} />
              AI 低碳优化策略
            </span>
            <span className={'tag ' + (!st && over ? 'red' : 'green')} style={{ marginLeft: 'auto' }}>
              {st ? '已采纳 ' + s.energy.strategyAt : over ? '负荷超限风险' : '负荷正常'}
            </span>
          </div>
          <div className="en-plan">
            <div>
              <span>原方案峰值</span>
              <strong>
                {fmt(k.baseline)} <small>kW</small>
              </strong>
            </div>
            <Icon name="ArrowRight" color="#6a8e92" size={19} />
            <div className="en-safe">
              <span>优化后峰值</span>
              <strong>
                {fmt(k.projected)} <small>kW</small>
              </strong>
            </div>
            <div className="en-saved">
              <span>预计削峰</span>
              <strong>↓ {fmt((1 - k.projected / k.baseline) * 100)}%</strong>
            </div>
          </div>
          <div className="en-measures">
            {MEASURES.map((m, i) => (
              <div key={m.name} className={'en-measure' + (st ? ' en-adopted' : '')}>
                <div className="en-measure-icon">
                  <Icon name={m.icon} size={19} />
                </div>
                <div className="grow">
                  <div className="row">
                    <b>{m.name}</b>
                    <span className="tag gray">{m.sys}</span>
                    {st && <Icon name="CircleCheck" size={15} color="#0a8f80" />}
                  </div>
                  <div className="en-detail">{m.text}</div>
                </div>
                <b className="en-cut">削峰 {fmt(reductions[i] / 10)} kW</b>
              </div>
            ))}
          </div>
          <div className="en-actions">
            <span>
              预计日节电 <b>{PLAN_SAVINGS} kWh</b> · 减碳 <b>{PLAN_SAVINGS * CARBON_FACTOR} kg</b>
            </span>
            <button className="btn pri" disabled={st} onClick={() => actions.applyStrategy()}>
              <Icon name={st ? 'Check' : 'ListChecks'} size={16} />
              {st ? '已采纳' : '采纳方案'}
            </button>
          </div>
        </div>
      </div>
      <div className="en-analysis">
        <Card title="逐时用电" sub="按分项占比折算 · kWh">
          <div className="en-plot">
            <Chart option={sub} />
          </div>
          <div className="en-note">
            <span>
              最高时段 {minuteText(bestHour * 60)} – {minuteText((bestHour + 1) * 60)}
            </span>
            <b>{fmt(byHour[bestHour])} kWh</b>
          </div>
        </Card>
        <Card title="园区能流图" sub="按楼栋分摊 · kWh">
          <div className="en-plot">
            <Chart option={sankey} />
          </div>
          <div className="en-note">
            <span>
              市电 <b>{fmt(k.kwh - PV_KWH)}</b>
            </span>
            <span>
              光伏 <b>{fmt(PV_KWH)}</b>
            </span>
          </div>
        </Card>
        <Card title="碳排核算" sub="近 7 日">
          <div className="en-plot">
            <Chart option={carbon} />
          </div>
          <div className="en-note">
            <span>今日目标已用</span>
            <b>{fmt((k.carbon / carbon.series[1].data.at(-1)) * 100)}%</b>
          </div>
        </Card>
        <Card
          title="总分核对"
          sub="单位 kWh"
          className="en-balance"
          right={<span className={'tag ' + (diff ? 'orange' : 'green')}>{diff ? '有差异' : '核对一致'}</span>}
        >
          <div className="en-total">
            {['总用电量', '分项合计'].map((name, i) => (
              <div key={name}>
                <span>{name}</span>
                <strong>{fmt(i ? sum : k.kwh)}</strong>
              </div>
            ))}
          </div>
          <div className="en-list">
            {SECTIONS.map((name, i) => (
              <div key={name} className="en-line">
                <span>{name}</span>
                <Bar v={PERCENTAGES[i]} color={sectionColors[i]} />
                <span>{PERCENTAGES[i]}%</span>
                <b className="num">{fmt(byUse[i] / 10)}</b>
              </div>
            ))}
          </div>
          <div className="en-note">
            <span>00:00 – {minuteText(k.minute)}</span>
            <span>
              差额 <b>{fmt(diff)} kWh</b>
            </span>
          </div>
        </Card>
      </div>
    </div>
  )
}
