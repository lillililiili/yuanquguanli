import { useMemo, useState } from 'react'
import Chart, { C, grad } from '../../components/Chart'
import { Empty, ErrorBox, Loading, Seg } from '../../components/base'
import { pointHistory } from '../../api/iot'
import { dateTime } from '../../format'
import { useLoad } from '../power/useLoad'
import { axisRange, normal } from './reading'

const RANGES = { h1: ['1 小时', 1, 'minute'], h24: ['24 小时', 24, 'hour'], d7: ['7 天', 168, 'hour'] }

/** 一个测点的曲线。没读数的时段断开。at 变了重新取，传最近一次读数的时间。start 是先看哪一段 */
export default function Trend({ point, at, start = 'h1' }) {
  const [range, setRange] = useState(start)
  const [, hours, interval] = RANGES[range]
  const { data, error, reload } = useLoad(() => {
    const now = Date.now()
    return pointHistory(point.pointId, {
      startAt: new Date(now - hours * 3600_000).toISOString(), endAt: new Date(now).toISOString(), interval,
    })
  }, [point.pointId, range, at])
  const option = useMemo(() => data && draw(data.items, point, range), [data, point.normalMin, point.normalMax, range])
  const has = data?.items.some((i) => i.avg != null)
  return (
    <div className="dv-trend">
      <div className="dv-trend-h">
        <b>{point.name}</b>
        {normal(point) && <span className="dv-limit">正常 {normal(point)}</span>}
        <Seg items={Object.entries(RANGES).map(([k, [name]]) => [k, name])} value={range} onChange={setRange} />
      </div>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ flex: 1, minHeight: 0 }}>
          {has && <Chart option={option} />}
          {data && !has && <Empty text="这段时间没有读数" />}
        </Loading>
      )}
    </div>
  )
}

function draw(items, point, range) {
  const limits = [point.normalMin, point.normalMax].filter((v) => v != null).map(Number)
  const values = items.map((i) => (i.avg == null ? null : Number(i.avg)))
  const known = values.filter((v) => v != null)
  const lo = Math.min(...known)
  const hi = Math.max(...known)
  // 限值离读数太远就不画，免得把曲线压成一条直线
  const span = Math.max(hi - lo, Math.abs(hi) * 0.2, 1)
  const near = limits.filter((v) => v > lo - span * 3 && v < hi + span * 3)
  const [min, max] = axisRange(Math.min(lo, ...near), Math.max(hi, ...near))
  const from = range === 'h1' ? 11 : 5
  return {
    animation: false,
    grid: { top: 16, right: 20, bottom: 24, left: 52 },
    tooltip: { ...C.tip, confine: true, valueFormatter: (v) => (v == null ? '没有读数' : `${Number(v).toFixed(2)} ${point.unit || ''}`) },
    xAxis: { type: 'category', ...C.axis, data: items.map((i) => dateTime(i.time).slice(from, 16)), boundaryGap: false },
    yAxis: { type: 'value', ...C.axis, splitNumber: 3, scale: true,
      ...(near.length && known.length ? { min, max } : {}) },
    series: [{
      name: point.name, type: 'line', smooth: 0.2, data: values, connectNulls: false, color: C.sg, lineStyle: { width: 2.2 },
      showSymbol: known.length < 40, symbolSize: 5, areaStyle: { color: grad(C.sg, 0.16) },
      markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: C.orange, type: 'dashed', width: 1.5 }, data: near.map((yAxis) => ({ yAxis })) },
    }],
  }
}
