import { useMemo } from 'react'
import { transformerHours } from '../../api/power'
import { DetailModal, Empty, ErrorBox, Loading } from '../../components/base'
import Chart, { C } from '../../components/Chart'
import { dateTime, text } from '../../format'
import { storageText, withUnit } from './OneLine'
import { useLoad } from './useLoad'

/** 点接线图上的元件看到的内容 */
export default function NodeDetail({ node, live = {}, onClose }) {
  const rows = [['类型', node.typeText], ['电压等级', text(node.voltageLevel)]]
  const add = (types, name, value) => types.includes(node.type) && rows.push([name, value])
  add(['BREAKER'], '开关位置', text(live.switchStateText))
  add(['LINE', 'METER'], '电压', withUnit(live.voltageKv, 2, 'kV'))
  add(['LINE', 'BREAKER'], '电流', withUnit(live.currentA, 1, 'A'))
  add(['METER', 'LOAD', 'PV'], '功率', withUnit(live.powerKw, 1, 'kW'))
  add(['STORAGE'], '功率', storageText(live.powerKw))
  add(['STORAGE'], '储能电量', withUnit(live.socPct, 1, '%'))
  add(['TRANSFORMER'], '额定容量', withUnit(node.ratedCapacityKva, 0, 'kVA'))
  add(['TRANSFORMER'], '视在功率', withUnit(live.apparentKva, 1, 'kVA'))
  add(['TRANSFORMER'], '负载率', withUnit(live.loadRatePct, 1, '%'))
  add(['TRANSFORMER'], '温度', withUnit(live.oilTempC, 1, '℃'))
  rows.push(['采集时间', dateTime(live.collectedAt)])
  if (live.missingReason) rows.push(['缺数原因', live.missingReason])
  return (
    <DetailModal title={node.name.replace('|', ' ')} icon="Zap" onClose={onClose}>
      <div className="kv pw-kv">
        {rows.flatMap(([k, v]) => [<span key={k}>{k}</span>, <span key={k + '值'}>{v}</span>])}
      </div>
      {node.type === 'TRANSFORMER' && <Hours id={node.id} />}
    </DetailModal>
  )
}

function Hours({ id }) {
  const { data, error, reload } = useLoad(() => transformerHours(id), [id])
  const option = useMemo(() => data && {
    grid: { left: 48, right: 44, top: 34, bottom: 24 },
    tooltip: C.tip,
    legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 6, textStyle: { fontSize: 11 } },
    xAxis: { type: 'category', data: data.items.map((i) => dateTime(i.hourStart).slice(11, 16)), ...C.axis },
    yAxis: [{ type: 'value', name: 'kVA', ...C.axis }, { type: 'value', name: '℃', ...C.axis, splitLine: { show: false } }],
    series: [
      { name: '平均视在功率', type: 'bar', data: data.items.map((i) => i.avgKva), itemStyle: { color: C.sg2 }, barMaxWidth: 16 },
      { name: '最高视在功率', type: 'line', data: data.items.map((i) => i.maxKva), symbolSize: 4, itemStyle: { color: C.blue } },
      { name: '最高温度', type: 'line', yAxisIndex: 1, data: data.items.map((i) => i.maxOilTempC), symbolSize: 4, itemStyle: { color: C.orange } },
    ],
  }, [data])
  return (
    <>
      <h4 className="pw-h4">最近 24 小时</h4>
      {error ? <ErrorBox error={error} onRetry={reload} />
        : data && !data.items.length ? <Empty />
          : <Loading on={!data} style={{ height: 240 }}>{option && <Chart option={option} />}</Loading>}
    </>
  )
}
