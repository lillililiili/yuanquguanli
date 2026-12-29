import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon'
import Chart, { C, grad } from './Chart'
import { Modal } from './common'
import { go } from '../store'
import '../pages/Ops.css'

const reference = m => (m.min ? '≥ ' : '≤ ') + m.limit + ' ' + m.unit
function trendOption(metric, stamp) {
  const [h, m] = stamp.split(':').map(Number)
  const minutes = h * 60 + m
  const labels = metric.data.map((_, i) => {
    const t = minutes - (metric.data.length - 1 - i) * 3
    return [Math.floor(t / 60), t % 60].map(n => String(n).padStart(2, '0')).join(':')
  })
  const hi = Math.max(...metric.data, metric.limit)
  const lo = Math.min(...metric.data, metric.limit)
  const pad = Math.max((hi - lo) * 0.24, hi * 0.025, 0.15)
  const round = metric.unit === 'kV' || metric.unit === 'A' && hi < 15 || hi < 1 ? 10 : 1
  const color = '#009688'
  return {
    animation: false, grid: { top: 16, right: 24, bottom: 24, left: 41 },
    tooltip: { ...C.tip, confine: true, valueFormatter: v => v + ' ' + metric.unit },
    xAxis: { type: 'category', ...C.axis, data: labels, boundaryGap: false, axisLabel: { ...C.axis.axisLabel, color:'#72899b' } },
    yAxis: { type: 'value', ...C.axis, splitNumber: 3, min: Math.max(0, Math.floor((lo-pad)*round)/round),
      max: Math.ceil((hi+pad)*round)/round, axisLabel: { ...C.axis.axisLabel, color:'#72899b' } },
    series: [{
      name: metric.label, type: 'line', smooth: 0.22, symbol: 'circle', symbolSize: 6,
      data: metric.data.map(value => ({
        value, itemStyle: { color: (metric.min ? value < metric.limit : value > metric.limit) ? '#e47c25' : color, borderWidth: 1, borderColor: 'white' },
      })),
      color, lineStyle: { color, width: 2.5 }, areaStyle: { color: grad(color, .20) },
      markLine: { silent: true, symbol: 'none', label: { show: false },
        lineStyle: { color: '#ed9d45', type: 'dashed', width: 1.6 }, data: [{ yAxis: metric.limit }] },
    }],
  }
}

function Evidence({ item, onClose }) {
  const ahu = item.id === 'AHU-3'
  return <Modal title={item.title + ' · 判断依据'} width="min(610px, 96vw)" icon="ClipboardCheck" onClose={onClose}
    foot={<button className="btn" onClick={onClose}>关闭</button>}>
    <div className="eq-evidence">
      <div>{item.location}　·　{item.source}</div>
      <table className="tbl"><thead><tr><th>监测指标</th><th>片段末值</th><th>参考范围</th><th>判断</th></tr></thead>
        <tbody>{item.metrics.map(m => <tr key={m.label}><td>{m.label}</td><td>{m.value} {m.unit}</td><td>{reference(m)}</td>
          <td className={m.exceeded ? 'eq-alert' : ''}>{m.exceeded ? (m.min ? '偏低' : '偏高') : '范围内'}</td></tr>)}</tbody>
      </table>
      <b>判断方法</b><p>对照各项读数与关注值，再结合运行状态及维保记录核实。{item.reason}</p>
      {ahu && <><b>TCN-GRU 分析示例</b>
        <p>先从一小段电流、电压波形中找出局部变化，再看这些变化是否连续出现。原诊断记录中，{item.warning ? '滤网堵塞这一类的得分为 93%。还需要结合压差、送风量和现场检查确认，不能单凭电流定性。' : '复核时正常这一类的得分为 98%。'}</p>
        <p>这里展示的是已有分析记录，页面没有调用在线诊断模型。{item.warning && '原记录中的 9 天是检修安排的参考窗口，实际期限由运维人员确认。'}</p></>}
      <small>图中数据取自场景记录，关注值用于辅助筛查，现场以设备参数和运行规程为准。</small>
    </div>
  </Modal>
}

export default function EquipmentMonitor({ groups, orders, initial, onOrder, onPredict }) {
  const [id, select] = useState(initial)
  const [which, metric] = useState(0)
  const [details, display] = useState(false)
  const [expanded, setExpanded] = useState(() => initial?.startsWith('PV-') || false)
  const list = useRef(null)
  const openPanel = useRef(null)
  const change = key => {
    if (key === id) return
    select(key)
    metric(0)
  }
  const group = groups.find(g => g.ids.includes(id))
  const toggleGroup = g => {
    if (g === group) {
      setExpanded(open => !open)
    } else {
      change(g.ids[0])
      setExpanded(true)
    }
  }
  useLayoutEffect(() => {
    if (!expanded) return
    // Only scroll the picker, keeping the chart and work orders in place.
    const box = list.current
    const panel = openPanel.current
    const top = panel.previousElementSibling.offsetTop - 5
    const bottom = panel.offsetTop + panel.offsetHeight + 5
    if (top < box.scrollTop) box.scrollTop = top
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight
  }, [expanded, group.name, id])
  const item = group.items.find(d => d.id === id)
  const reading = item.metrics[which]
  const stamp = item.stamp || '14:28:36'
  const option = useMemo(() => trendOption(reading, stamp), [reading, stamp])
  const task = orders.find(o => o.deviceId === item.row.id && !o.finished)
  const prediction = id === 'AHU-3'
  const predicted = prediction && orders.find(o => o.src === 'EV-1214-033')
  const alert = item.warning
  return <section className="eq-overview">
    <div className="card eq-picker">
      <div className="card-h"><h3>重点设备</h3><span className="sub">按类型查看</span></div>
      <div className="eq-types" ref={list}>
        {groups.map(g => {
          const open = expanded && g === group
          const panelId = 'equipment-' + g.ids[0]
          return <Fragment key={g.name}>
            <button type="button" className="eq-type" aria-pressed={g === group}
              aria-expanded={open} aria-controls={panelId} onClick={() => toggleGroup(g)}>
              <span className="eq-symbol"><Icon name={g.icon} size={19}/></span>
              <b>{g.name}</b><small>{g.items.length} 台</small>
              {g.alerts > 0 && <span className="eq-count">{g.alerts} 待核查</span>}
              <Icon name="ChevronRight" size={15}/>
            </button>
            <div id={panelId} className="eq-devices" role="group" aria-label={g.name} hidden={!open}
              ref={open ? openPanel : null}>
              {open && g.items.map(d =>
                <button key={d.id} type="button" className="eq-device" aria-current={d.id === id}
                  onClick={() => change(d.id)}>
                  <span>{d.title}</span>
                  <small className={d.warning ? 'eq-alert' : ''}>{d.warning ? '待核查' : d.mode}</small>
                </button>
              )}
            </div>
          </Fragment>
        })}
      </div>
    </div>
    <section className="card eq-chart" id="ops-diag">
      <div className="eq-top">
        <select aria-label="选择监测设备" value={id} onChange={e => change(e.target.value)}>
          {group.items.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}
        </select>
        <span className="eq-place"><Icon name="MapPin" size={14}/>{item.location}</span>
        <span className="eq-state">{item.mode}</span>
      </div>
      <section className="eq-metrics">{item.metrics.map((m, i) =>
        <button type="button" key={m.label} aria-pressed={i === which} onClick={() => metric(i)}>
          <span>{m.label}{m.exceeded && <em>{m.min ? '偏低' : '偏高'}</em>}</span>
          <strong className={m.exceeded ? 'eq-alert' : ''}>{m.value}<small>{m.unit}</small></strong>
          <span>参考 {reference(m)}</span>
        </button>)}</section>
      <div className="eq-key"><b>{reading.label}趋势</b><span>15 分钟 · {reading.unit}</span>
        <span className="eq-mark">关注值 {reading.limit} {reading.unit}</span>
      </div>
      <div className="eq-plot"><Chart option={option} /></div>
    </section>
    <section className="card eq-analysis">
      <div className="card-h"><h3>诊断与处置</h3>
        <button className="eq-link" type="button" onClick={() => display(true)}>查看依据<Icon name="ChevronRight" size={14}/></button></div>
      <div className="eq-body">
        <div className={'eq-outcome' + (alert ? ' warn' : '')}>
          <Icon name={alert ? 'CircleAlert' : 'CircleCheck'} size={18}/><b>{item.result}</b>
        </div>
        <div className="eq-explain">
          <b><Icon name="ChartNoAxesCombined" size={16}/>判断依据</b>
          <p>{item.reason}</p>
        </div>
        <div className="eq-explain">
          <b><Icon name="ClipboardCheck" size={16}/>处置建议</b>
          <p>{item.next}</p>
        </div>
        <div className="eq-actions">
          {item.link && <button type="button" className="btn" onClick={() => go('#/events/' + item.link)}>关联事件</button>}
          <button type="button" className="btn pri" onClick={() => prediction && !task ? onPredict() : onOrder(item)}>
            <Icon name="ClipboardList" size={15}/>
            {task || predicted ? '查看维护工单' : prediction ? '生成预测性维护工单' : '创建维保工单'}
          </button>
        </div>
      </div>
    </section>
    {details && <Evidence item={item} onClose={() => display(false)}/>}
  </section>
}
