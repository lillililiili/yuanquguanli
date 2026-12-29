import { C, grad } from './Chart'
import { SIM_DATE } from '../store'
import { LIMIT, dayProfile, minuteText, optimized } from '../data/energy'

export const sectionColors = [C.sg2, C.blue, C.orange, C.purple]

export function historySeries(count, minute) {
  return Array.from({ length: count }, (_, i) => {
    const offset = count - i - 1
    const date = new Date(SIM_DATE + 'T12:00:00')
    date.setDate(date.getDate() - offset)
    const limit = offset ? 1440 : minute
    const { values, cumulative } = dayProfile(offset)
    const kwh = cumulative[limit]
    return {
      day: date.getMonth() + 1 + '/' + date.getDate(),
      weekend: [0, 6].includes(date.getDay()),
      peak: Math.max(...values.slice(0, limit + 1)),
      avg: +((kwh * 60) / Math.max(limit, 1)).toFixed(1),
      kwh: +kwh.toFixed(1),
    }
  })
}

export function loadOption(k, strategy, range = 'today', view = 'home') {
  const legend = { right: 0, top: 0, itemWidth: 14, itemHeight: 8, textStyle: { color: '#4d5f5d', fontSize: 12 } }
  const grid = { left: 43, right: 21, top: 36, bottom: 24 }
  const yAxis = { type: 'value', ...C.axis, name: 'kW', nameTextStyle: { color: '#8a9a98' } }
  if (range !== 'today') {
    const days = historySeries(range === '7d' ? 7 : 30, k.minute)
    return {
      grid,
      tooltip: C.tip,
      legend,
      animation: false,
      xAxis: { type: 'category', data: days.map((d) => d.day), ...C.axis },
      yAxis,
      series: [
        {
          name: '日最大负荷',
          type: 'bar',
          data: days.map((d) => d.peak),
          barMaxWidth: 18,
          itemStyle: { color: C.sg2, borderRadius: [3, 3, 0, 0] },
        },
        {
          name: '日平均负荷',
          type: 'line',
          data: days.map((d) => d.avg),
          symbolSize: 4,
          lineStyle: { color: C.blue, width: 2 },
        },
      ],
    }
  }
  const home = view === 'home',
    compact = view === 'compact'
  const duration = compact ? 180 : 480
  const start = home
    ? 0
    : Math.max(0, Math.min(1440 - duration, Math.floor(k.minute / 60) * 60 - (compact ? 60 : 240)))
  const end = home ? 1440 : start + duration
  const xs = Array.from({ length: end - start + 1 }, (_, i) => i + start)
  const { values } = dayProfile()
  const today = xs.map((m) => (m <= k.minute ? values[m] : null))
  const base = xs.map((m) => (m >= k.minute && m <= k.end ? values[m] : null))
  const plan = xs.map((m) =>
    m === k.minute ? values[m] : m > k.minute && m <= k.end ? optimized(values[m]) : null,
  )
  const line = (name, data, color, style = 'solid', fill = 0) => ({
    name,
    type: 'line',
    data,
    symbol: 'none',
    lineStyle: { color, width: style === 'dashed' ? 1.6 : 2.25, type: style },
    itemStyle: { color },
    areaStyle: fill ? { color: grad(color, fill) } : undefined,
  })
  const mark = (value, color, lower = false) => ({
    symbol: 'roundRect',
    symbolSize: home ? [43, 18] : [76, 22],
    symbolOffset: [0, lower ? 20 : -17],
    itemStyle: { color },
    label: { fontSize: 11, color: '#fff' },
    data: [{ coord: [minuteText(k.peakMinute), value], value: (home ? '' : '峰值 ') + value.toFixed(1) }],
  })
  const actual = line('今日负荷', today, C.sg2, 'solid', 0.23)
  actual.markLine = {
    silent: true,
    symbol: 'none',
    data: [
      {
        yAxis: LIMIT,
        lineStyle: { color: C.red, type: 'dashed' },
        label: {
          formatter: compact ? '900' : '负荷上限 900 kW',
          color: C.red,
          fontSize: 11,
          position: 'insideStartTop',
        },
      },
    ],
  }
  const count = k.forecastLength
  const showBoth = strategy && view === 'energy'
  const forecastName = `预测（${count}分钟）`
  const expected = line(
    strategy ? '优化后预测' : forecastName,
    strategy ? plan : base,
    strategy ? C.sg : C.purple,
    'dashed',
    0.13,
  )
  if (!compact) expected.markPoint = mark(k.peak, k.peak > LIMIT ? C.red : C.sg, showBoth)
  const series = [actual]
  if (home) series.push(line('昨日负荷', dayProfile(1).values, C.blue, 'dashed'))
  if (showBoth) {
    const original = line('原方案预测', base, '#8595a0', 'dashed')
    original.markPoint = mark(k.baseline, '#697d8e')
    series.push(original)
  }
  series.push(expected)
  const lower = Math.min(...values.slice(start, k.end + 1), k.peak)
  return {
    animation: false,
    grid: compact ? { left: 37, right: 21, top: 31, bottom: 22 } : grid,
    tooltip: { ...C.tip, confine: true, valueFormatter: (v) => (v == null ? '—' : v.toFixed(1) + ' kW') },
    legend: compact ? { ...legend, itemWidth: 10, textStyle: { fontSize: 10 } } : legend,
    xAxis: {
      type: 'category',
      data: xs.map(minuteText),
      boundaryGap: false,
      ...C.axis,
      axisLabel: { ...C.axis.axisLabel, interval: (home ? 180 : 60) - 1, hideOverlap: true },
    },
    yAxis: {
      ...yAxis,
      min: home ? 0 : Math.max(0, Math.floor((lower - 80) / 100) * 100),
      max: home ? 1200 : 1100,
      splitNumber: 5,
    },
    series,
  }
}
