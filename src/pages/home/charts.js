import { C } from '../../components/Chart'
import { dateTime, num } from '../../format'
import { CATEGORY_COLOR, clock, loadOption } from '../energy/charts'

const DAY = 86400_000
const nextDay = (t) => new Date(new Date(t).getTime() + DAY).toISOString()

/** 今天的负荷，加上昨天同一时刻的虚线。有预测也画上 */
export function dayOption({ date, today, yesterday }) {
  const option = loadOption(today, date)
  const [now, ...rest] = option.series
  return {
    ...option,
    series: [{ ...now, name: '今日' }, {
      name: '昨日', type: 'line', symbol: 'none', data: yesterday.items.map((i) => [nextDay(i.time), i.loadKw]),
      lineStyle: { color: C.blue, width: 1.6, type: 'dashed' }, itemStyle: { color: C.blue },
    }, ...rest],
  }
}

/** 每天最高负荷 */
export function peakOption(items) {
  return {
    grid: { left: 50, right: 16, top: 30, bottom: 26 },
    tooltip: { ...C.tip, confine: true, formatter: ([p]) => {
      const i = items[p.dataIndex]
      return `${i.date}<br/>${i.maxKw == null ? '没有读数' : `最高 ${num(i.maxKw, 1)} kW，${clock(i.maxAt)}`}`
    } },
    xAxis: { type: 'category', data: items.map((i) => `${+i.date.slice(5, 7)}/${+i.date.slice(8)}`), ...C.axis },
    yAxis: { type: 'value', name: 'kW', nameTextStyle: { color: '#8a9a98' }, ...C.axis },
    series: [{ name: '每日最高负荷', type: 'bar', barMaxWidth: 22, data: items.map((i) => i.maxKw), itemStyle: { color: C.sg2, borderRadius: [3, 3, 0, 0] } }],
  }
}

export const shareOption = (items) => ({
  tooltip: { ...C.tip, trigger: 'item', confine: true, formatter: (p) => `${p.marker}${p.name} ${num(p.value, 1)} kWh` },
  series: [{
    type: 'pie', radius: ['60%', '84%'], padAngle: 2, itemStyle: { borderRadius: 4 }, label: { show: false }, cursor: 'default',
    data: items.filter((i) => i.energyKwh != null).map((i) => ({ name: i.categoryText, value: i.energyKwh, itemStyle: { color: CATEGORY_COLOR[i.category] } })),
  }],
})

/** 昨天这个时刻的负荷，没有返回 null */
export function sameTimeYesterday(items, at) {
  const time = new Date(at).getTime() - DAY
  const near = items.findLast((i) => new Date(i.time).getTime() <= time)
  return near && time - new Date(near.time).getTime() < 10 * 60_000 ? near.loadKw : null
}

/** 今天的只写时刻，以前的带上日期 */
export const shortTime = (t, today) => (dateTime(t).slice(0, 10) === today ? clock(t) : dateTime(t).slice(5, 16))
