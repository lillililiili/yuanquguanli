// 能源页几张图的配置。数字都来自接口，没有的点留空
import { C, grad } from '../../components/Chart'
import { dateTime, num } from '../../format'

export const CATEGORY_COLOR = { HVAC: C.sg2, LIGHTING: C.blue, POWER: C.orange, OTHER: C.purple }
export const clock = (t) => dateTime(t).slice(11, 16)
const HOUR = 3600_000
const legend = { top: 0, right: 0, itemWidth: 12, itemHeight: 7, textStyle: { fontSize: 12, color: '#4d5f5d' } }
const nameTextStyle = { color: '#8a9a98' }
const kwh = (v) => (v == null ? '—' : num(v, 1) + ' kWh')

/** 预测里还没到的最高一点；没有预测或都过去了返回 null */
export function peakAhead(curve, now = Date.now()) {
  const ahead = (curve?.forecast?.items || []).filter((i) => new Date(i.time) > now)
  return ahead.length ? ahead.reduce((a, b) => (b.forecastKw > a.forecastKw ? b : a)) : null
}

export function loadOption(curve, date) {
  const start = new Date(date + 'T00:00:00+08:00').getTime()
  const real = curve.items.map((i) => [i.time, i.loadKw])
  const last = curve.items.findLast((i) => i.loadKw != null)
  const next = (curve.forecast?.items || []).filter((i) => !last || new Date(i.time) > new Date(last.time)).map((i) => [i.time, i.forecastKw])
  const peak = peakAhead(curve)
  const series = [{
    name: '实测', type: 'line', symbol: 'none', data: real, lineStyle: { color: C.sg2, width: 2.6 }, itemStyle: { color: C.sg2 },
    areaStyle: { color: grad(C.sg2, 0.18) },
    markLine: curve.limitKw == null ? undefined : {
      silent: true, symbol: 'none', lineStyle: { color: C.red, type: 'dashed' },
      label: { position: 'insideStartTop', color: C.red, formatter: `上限 ${num(curve.limitKw)} kW` }, data: [{ yAxis: curve.limitKw }],
    },
  }]
  if (next.length) {
    series.push({
      name: '预测', type: 'line', symbol: 'none', data: last ? [[last.time, last.loadKw], ...next] : next,
      lineStyle: { color: C.purple, width: 2.4, type: 'dashed' }, itemStyle: { color: C.purple },
      markPoint: peak && { symbol: 'circle', symbolSize: 9, label: { show: false }, data: [{ coord: [peak.time, peak.forecastKw] }] },
    })
  }
  return {
    grid: { left: 50, right: 16, top: 34, bottom: 26 },
    legend,
    tooltip: { ...C.tip, confine: true, formatter: (ps) => [clock(ps[0].value[0]),
      ...ps.map((p) => `${p.marker}${p.seriesName} ${p.value[1] == null ? '—' : num(p.value[1], 1) + ' kW'}`)].join('<br/>') },
    xAxis: { type: 'time', min: start, max: start + 24 * HOUR, ...C.axis, splitLine: { show: false },
      axisLabel: { ...C.axis.axisLabel, formatter: clock } },
    yAxis: { type: 'value', name: 'kW', nameTextStyle, ...C.axis, max: (v) => Math.ceil(Math.max(v.max, curve.limitKw || 0) / 100 + 0.5) * 100 },
    series,
  }
}

export function hourlyOption(items, names) {
  const hours = [...Array(24).keys()]
  const at = Object.fromEntries(items.map((i) => [i.category + Number(clock(i.hourStart).slice(0, 2)), i.energyKwh]))
  return {
    grid: { left: 42, right: 8, top: 34, bottom: 22 },
    legend: { ...legend, right: undefined, left: 0 },
    tooltip: { ...C.tip, confine: true, valueFormatter: kwh },
    xAxis: { type: 'category', data: hours.map((h) => String(h).padStart(2, '0') + ':00'), ...C.axis },
    yAxis: { type: 'value', ...C.axis },
    series: names.map(([code, name]) => ({
      name, type: 'bar', stack: '用电', barMaxWidth: 20, itemStyle: { color: CATEGORY_COLOR[code] }, data: hours.map((h) => at[code + h] ?? null),
    })),
  }
}

/** 总表 → 楼栋 → 分项。楼栋加起来比总表少的那部分单独画出来 */
export function flowOption({ totalKwh, buildings, items }, names) {
  const metered = buildings.filter((b) => b.energyKwh > 0)
  const rest = totalKwh == null ? 0 : totalKwh - metered.reduce((a, b) => a + b.energyKwh, 0)
  const links = metered.map((b) => ({ source: '园区', target: b.buildingName, value: b.energyKwh }))
  if (totalKwh > 0 && rest > totalKwh * 0.001) links.push({ source: '园区', target: '未分到楼栋', value: rest })
  const nameOf = Object.fromEntries(names)
  for (const i of items) links.push({ source: i.buildingName, target: nameOf[i.category], value: i.energyKwh })
  const used = new Set(links.flatMap((l) => [l.source, l.target]))
  const color = Object.fromEntries([['园区', C.sg], ['未分到楼栋', C.gray], ...names.map(([code, name]) => [name, CATEGORY_COLOR[code]])])
  return {
    tooltip: { ...C.tip, trigger: 'item', confine: true, valueFormatter: kwh },
    series: [{
      type: 'sankey', left: 4, right: 78, top: 8, bottom: 8, nodeWidth: 11, nodeGap: 14, nodeAlign: 'left', emphasis: { focus: 'adjacency' }, animation: false,
      lineStyle: { color: 'gradient', opacity: 0.35 }, label: { fontSize: 12, color: '#1d2b2a' },
      data: [...used].map((name) => ({ name, itemStyle: { color: color[name] || C.blue } })), links,
    }],
  }
}

export function carbonOption(items) {
  return {
    grid: { left: 40, right: 8, top: 28, bottom: 22 },
    tooltip: { ...C.tip, confine: true, valueFormatter: (v) => (v == null ? '—' : num(v, 2) + ' t') },
    xAxis: { type: 'category', data: items.map((i) => `${+i.date.slice(5, 7)}/${+i.date.slice(8)}`), ...C.axis },
    yAxis: { type: 'value', name: 't', nameTextStyle, ...C.axis },
    series: [{ name: '碳排放', type: 'bar', barMaxWidth: 25, data: items.map((i) => (i.carbonKg == null ? null : i.carbonKg / 1000)),
      itemStyle: { color: C.sg2, borderRadius: [3, 3, 0, 0] } }],
  }
}
