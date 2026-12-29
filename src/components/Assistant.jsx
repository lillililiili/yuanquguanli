import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { AlertStatus, alertStage } from './AlertStatus'
import { GatewayQuestion } from './LocalModels'
import { providers, useGateway } from '../data/modelGateway'
import { detectionFor } from '../data/modelLayers'
import ModelReview from './ModelReview'
import './AssistantLayers.css'
import Chart from './Chart'
import { loadOption } from './LoadTrend'
import {
  useStore,
  actions,
  ui,
  kpis,
  activeEvents,
  getState,
  go,
  fmtTime,
  simSec,
  STEPS,
  bld,
  SIM_DATE,
} from '../store'
import { BUILDINGS, getFloorPlan, PARK_NAME } from '../data/park'
import { SCENARIO_EVENTS } from '../data/events'
import { BATTERY_MWH, BATTERY_SOC, PV_KWH, LIMIT, CARBON_FACTOR, PERCENTAGES, PLAN_SAVINGS, trendText } from '../data/energy'
import { equipmentOrders, todaySummary } from './WorkOrders'

const layerQuestion = '小模型和大模型如何分工？'
export const SUGGEST = [
  '今天园区整体运行情况怎么样？',
  '预测未来一小时的负荷峰值，怎么优化？',
  '当前有哪些未处理的告警？',
  '追溯配电房温度过高事件的处置过程',
  '哪些设备需要预测性维护？',
  '生成今日园区运行日报',
  '今天停车和访客情况如何？',
  '今天光伏发了多少电，储能还剩多少？',
]

function maintenance(s) {
  const ahu = s.events.find((e) => e.id === 'EV-1214-033')
  if (ahu?.archived)
    return '研发中心 AHU-3 的维护事件已归档。综合办公楼 AHU-5 有过滤器轻度堵塞风险，建议结合维保周期安排复查。'
  return (
    '研发中心 AHU-3 存在进风过滤器堵塞风险，' +
    (ahu ? '处置进度可在关联事件查看。' : '建议安排维护检查。') +
    '综合办公楼 AHU-5 存在过滤器轻度堵塞风险，建议安排复查。'
  )
}
function forecast(k, energy) {
  const note = energy.strategy
    ? `已于 ${energy.strategyAt} 采纳优化方案。${k.peakTime} 的预测峰值由 ${k.baseline.toFixed(1)} kW 调整为 ${k.peak.toFixed(1)} kW`
    : `预计 ${k.peakTime} 出现负荷峰值 ${k.peak.toFixed(1)} kW`
  return (
    note + (k.peak > LIMIT ? `，超出负荷上限 ${(k.peak - LIMIT).toFixed(1)} kW。` : `，未超过 ${LIMIT} kW 负荷上限。`)
  )
}
function statusSummary(k) {
  return `今日共记录 ${k.total} 起事件，已闭环 ${k.closed} 起，待处理 ${k.active} 起，其中紧急 ${k.urgent} 起。`
}
function reportSnapshot(s, sec = simSec()) {
  const k = kpis(s, sec)
  const ev = [...s.events].sort((a, b) => Number(a.archived) - Number(b.archived) || b.time.localeCompare(a.time))
  const orders = todaySummary(equipmentOrders(s.events, s.maintenanceOrders))
  return {
    k,
    time: fmtTime(sec, false),
    date: SIM_DATE,
    forecast: forecast(k, s.energy),
    maintenance: maintenance(s),
    workCount: orders.today.length,
    workClosed: orders.completed,
    saved: s.energy.savedKwh,
    records: ev.map((e) => [e.time, e.title, e.place, e.archived || e.step >= 4 ? '—' : e.level, alertStage(e)]),
  }
}

// 把证据随回答一起保存，重看历史消息时不替换为最新读数。
function ledger(name, detail) {
  return { name, source: '仅查业务记录', detail }
}
function loadDetection(k) {
  return {
    name: '分钟级负荷预测',
    source: '离线负荷曲线',
    detail: `当前负荷 ${k.load.toFixed(1)} kW，未来一小时原方案峰值 ${k.baseline.toFixed(1)} kW，园区需量上限 ${LIMIT} kW。`,
  }
}
function answer(q, s) {
  const sec = simSec(),
    k = kpis(s, sec),
    act = activeEvents(s)
  const has = (re) => re.test(q)
  const task = (text, items, detection) => ({ text, detection, blocks: items.length ? [{ type: 'actions', items }] : [] })
  const goto = (label, path, pri = false) => ({ label, act: 'goto:#/' + path, pri })
  const building = BUILDINGS.find((x) => q.includes(x.name) || q.includes(x.short))
  const pending = act.filter(e => e.step < 4)
  const top = pending.find(e => e.level === '紧急') || pending[0]
  if (has(/小模型|大模型|模型分层|分层架构|模型分工|模型管理/)) {
    return task(
      '大模型负责把检测结果讲清楚，回答问题、追溯事件、整理日报。业务查询默认用本地规则汇总。启用内网模型后，可预览要发送的内容，再确认交给模型解读。',
      [goto('智慧安防', 'security'), goto('能源管理', 'energy'), goto('设备运维', 'ops'),
        ...(!s.inDemo ? [goto('AI 模型管理', 'system/models', true)] : [])],
      {
        name: '识别、预测与诊断', source: '分工说明',
        detail: '安防事件记录用 DAST-Mamba 标识异常和位置，能源页用分钟级负荷曲线估算用电高峰，设备运维用 TCN-GRU 诊断记录辅助排查空调故障。',
        skipReview: true,
      },
    )
  }
  if (has(/日报|报告|周报|简报|汇报/)) {
    const report = reportSnapshot(s, sec)
    return {
      detection: {
        name: '分钟级负荷预测', source: '离线曲线与设备工单',
        detail: `${forecast(k, s.energy)}设备工单共 ${report.workCount} 单，已闭环 ${report.workClosed} 单。`,
      },
      text: `${has(/周报/) ? '当前仅支持按业务日汇总。' : ''}已整理《${PARK_NAME}运行日报》。截至 ${report.time}，累计用电 ${k.kwh.toFixed(1)} kWh，折合碳排放 ${k.carbon.toFixed(2)} tCO₂。${statusSummary(k)}`,
      blocks: [{ type: 'report', report }],
    }
  }
  const securityDetection = has(/DAST[- ]?Mamba|安防识别|安防事件识别/i)
  if (securityDetection || has(/追溯|回溯|过程|怎么处理的|经过|EV-\d|消防通道占用/i)) {
    const e =
      s.events.find((x) => q.toUpperCase().includes(x.id)) ||
      s.events.find((x) => q.includes(x.title)) ||
      s.events.find((x) => x.analysis && (q.includes(x.title.slice(0, 3)) || q.includes(x.place.slice(0, 3)))) ||
      (securityDetection && s.events.find(x => /DAST-Mamba/.test(x.source?.model)))
    if (!e) return task('请提供事件编号或完整标题。', [goto('查询事件', 'events')],
      { ...ledger('事件查询', '没有匹配到当日事件。'), skipReview: true })
    const cause = e.analysis?.causes?.[0]?.text
    const links = [goto('打开事件详情', 'events/' + e.id)]
    if (e.loc?.b) links.push(goto('孪生定位', ['twin', e.loc.b, e.loc.f, e.loc.dev].filter(Boolean).join('/')))
    return {
      detection: detectionFor(e),
      text: `「${e.title}」于 ${e.time} 在${e.place}被记录。当前进度为${alertStage(e)}。${cause ? '主要关联因素为' + cause + '。' : ''}`,
      blocks: [
        { type: 'timeline', id: e.id, rows: e.timeline },
        { type: 'actions', items: links },
      ],
    }
  }
  if (has(/配电柜|开关柜|进线柜|母联柜|计量柜|[12]AA1/i)) {
    const id = has(/计量柜/) ? 'P1-HV2' : has(/高压|10\s*kV/i) ? 'P1-HV1' : has(/母联/) ? 'P1-CAB3' : has(/2AA1/i) ? 'P1-CAB2' : 'P1-CAB1'
    return task('1 号配电房设有高压室、变压器室和低压室。请选择柜体查看档案，开关位置和电流需以现场记录为准。', [
      goto('查看柜体', 'twin/P1/1/' + id, true), goto('查看设备运维', 'ops'),
    ], ledger('配电设备档案', `匹配到 1 号配电房点位 ${id}。`))
  }
  if (has(/变压器|排风机|配电房.*(?:温|告警|风险|异常)/)) {
    const e = s.events.find(item => item.id === 'EV-1214-031')
    const links = [goto('查看变压器室', 'twin/P1/1/P1-ENV1', true)]
    if (e) links.push(goto('查看温度事件', 'events/' + e.id))
    return task(e ? '1 号配电房的告警来自变压器室环境温度。' +
      (e.archived ? '事件已归档。' + e.handleResult : '告警时室温为 ' + e.metric.value + '，超过 ' + e.metric.thr + '。排风机 F-02 电流为 0 A，2 号变压器负载率为 86%。请结合现场检查结果判断设备状态。')
      : '当前没有匹配的变压器室温度事件，请到配电房查看设备状态。', links,
      e ? detectionFor(e) : ledger('站房监测', '未查到变压器室温度告警记录。'))
  }
  if (has(/光伏|储能|光储|荷电状态|SOC/i) && !has(/故障|告警|异常|位置|在哪|哪里|怎么走|工单|巡检/) && (!has(/设备/) || has(/发电|发了|剩|还有|多少|容量|几度|运行/)))
    return task(`光伏发电约占今日园区用电量的 ${(100 * PV_KWH / k.kwh).toFixed(1)}%。储能系统额定容量 ${BATTERY_MWH} MWh，当前存储电量约 ${Math.round(BATTERY_MWH * BATTERY_SOC * 10)} kWh。`, [
      goto('查看能源管理', 'energy', true), goto('查看储能站', 'twin/E1/1/E1-BMS'),
    ], ledger('光伏与储能', `光伏电表累计发电 ${PV_KWH.toLocaleString()} kWh，储能电池荷电状态为 ${BATTERY_SOC}%。`))
  if (has(/预测性维护|暖通|空调机|空调.*(?:故障|诊断|滤网)|空气处理机组|AHU|TCN[- ]?GRU/i)) {
    const ev = s.events.find((e) => e.id === 'EV-1214-033')
    return task(`设备在线率 ${k.online}%。${maintenance(s)}`, [
      ev ? goto('查看关联事件', 'events/' + ev.id) : { label: '发起预测性维护', act: 'inject:ahu', pri: true },
      goto('查看设备运维', 'ops/AHU-3'),
    ], ev ? detectionFor(ev) : { ...detectionFor(SCENARIO_EVENTS.ahu), source: '历史诊断记录' })
  }
  if (building) {
    const ev = act.filter((e) => e.loc?.b === building.id)
    const info = bld(building.id, s, sec)
    const count = Array.from(
      { length: building.floors },
      (_, i) => getFloorPlan(building.id, i + 1).devices.length,
    ).reduce((a, b) => a + b, 0)
    return task(
      `${building.name}共 ${building.floors} 层，平面设备 ${count} 台，在楼 ${info.people} 人。今日用电 ${info.kwh} kWh，当前负荷 ${info.kw} kW。${ev.length ? '有 ' + ev.length + ' 条待处理告警，涉及' + ev.map((e) => e.title).join('、') + '。' : '当前无待处理告警。'}`,
      [goto('在数字孪生中查看', 'twin/' + building.id, true), ...ev.map((e) => goto(e.title, 'events/' + e.id))],
      ev.length ? detectionFor(ev[0]) : ledger('楼栋档案', `已核对${building.name}的设备、人员和用能记录。`),
    )
  }
  if (has(/峰值|负荷|用电|能耗|节能|电费|碳|优化/)) {
    const items = [goto('查看能源管理', 'energy')]
    if (!s.energy.strategy) items.unshift({ label: '采纳优化方案', act: 'strategy', pri: true })
    return {
      detection: loadDetection(k),
      text: `${forecast(k, s.energy)}空调用电占 ${PERCENTAGES[0]}%。${s.energy.strategy ? '' : '建议空调错峰、公共区调光、储能削峰，预计峰值降至 ' + k.projected.toFixed(1) + ' kW。'}预计日节电 ${PLAN_SAVINGS} kWh。今日累计用电 ${k.kwh.toFixed(1)} kWh，折合碳排放 ${k.carbon.toFixed(2)} tCO₂。${has(/电费/) ? '未设置分时电价，暂不估算费用。' : ''}`,
      blocks: [
        { type: 'chart', k, strategy: s.energy.strategy },
        { type: 'actions', items },
      ],
    }
  }
  if (has(/维护|故障|设备|机组|诊断|检修|巡检/) && !has(/告警|事件|待处理|风险|隐患|异常/))
    return task(`园区有 ${k.devices.toLocaleString()} 台在册设备，在线 ${(k.devices - k.offline).toLocaleString()} 台，离线 ${k.offline} 台，在线率为 ${k.online}%。目前有 ${act.filter(e => e.cat === '设备').length} 起设备类事件待处理。可在设备运维中按编号、名称或楼栋查询。`, [
      goto('查看设备运维', 'ops', true), goto('查看事件中心', 'events'),
    ], ledger('设备台账', `已核对 ${k.devices.toLocaleString()} 台设备，其中 ${k.offline} 台离线。`))
  if (has(/告警|事件|待处理|风险|隐患|异常/))
    return {
      detection: top ? detectionFor(top) : ledger('事件台账', act.length ? '剩余事件已完成现场处置，等待复核或归档。' : '当前没有待处理事件。'),
      text: statusSummary(k) + (top ? `建议优先查看「${top.title}」。` : ''),
      blocks: [{ type: 'events', rows: act.map(({ id, title, place, level }) => ({ id, title, place, level })) }],
    }
  if (has(/车位|停车|车辆|访客|人数|人员|通行/))
    return task(
      `当前在园 ${k.people} 人，其中访客 ${k.visIn} 人。今日累计到访 ${k.visitors} 人，待审批 ${s.visitors.filter((v) => v.status === '待审批').length} 人。在场车辆 ${k.cars} 辆，已入位 ${k.parked} 辆，剩余车位 ${k.free} 个，占用率 ${((k.parked / (k.parked + k.free)) * 100).toFixed(1)}%。`,
      [goto('查看通行管理', 'access')],
      ledger('通行与停车', `今日入园 ${k.pin} 人次，车辆入场 ${k.cin} 辆次、出场 ${k.cout} 辆次。`),
    )
  if (has(/传统|价值|成效|提升|效率|对比/))
    return task(
      `${statusSummary(k)}今日事件闭环率为 ${k.total ? ((k.closed / k.total) * 100).toFixed(1) + '%' : '—'}，平均闭环用时 ${k.avgClose} 分钟。当前资料不支持测算同比收益或人工成本降幅。`,
      [goto('查看事件中心', 'events')],
      ledger('处置记录', `当日共 ${k.total} 起事件，其中 ${k.closed} 起已归档。`),
    )
  if (has(/整体|情况|怎么样|概况|态势|总结|今天|园区/))
    return {
      detection: top ? detectionFor(top) : loadDetection(k),
      text: `截至 ${fmtTime(sec, false)}，${statusSummary(k)}${top ? '优先关注「' + top.title + '」。' : ''}${forecast(k, s.energy)}`,
      blocks: [
        { type: 'kpis', k },
        {
          type: 'actions',
          items: [
            { label: '查看待处理告警', act: 'ask:当前有哪些未处理的告警？' },
            { label: '生成今日运行日报', act: 'ask:生成今日园区运行日报' },
          ],
        },
      ],
    }
  return {
    detection: { ...ledger('业务查询', '未匹配到相关记录。'), skipReview: true },
    text: '可使用楼栋名称、事件编号或下方常用问题查询。',
    blocks: [{ type: 'suggest' }],
  }
}

export function runAct(act) {
  if (act === 'strategy') return actions.applyStrategy()
  if (act.startsWith('goto:')) {
    go(act.slice(5))
    ui.emit('closeAI')
    return
  }
  if (act.startsWith('ask:')) return ui.emit('ask', act.slice(4))
  if (act.startsWith('inject:')) {
    const id = actions.inject(act.slice(7))
    go('#/events/' + id)
    ui.emit('closeAI')
  }
  if (act === 'report') ui.emit('report')
}

export function ask(q) {
  if (!q?.trim()) return
  const id = 'm' + Date.now()
  const response = answer(q.trim(), getState())
  const time = fmtTime(simSec(), false)
  actions.chatPush({ id: id + 'u', role: 'user', text: q.trim(), time })
  actions.chatPush({ id, role: 'ai', time, steps: [], status: 'done', ...response })
}

function Block({ b }) {
  const s = useStore()
  if (b.type === 'kpis') {
    const k = b.k || kpis(s)
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginTop: 8 }}>
        {[
          ['实时负荷', k.load + ' kW'],
          ['在园人数', k.people],
          ['待处理告警', k.active],
          ['设备在线率', k.online + '%'],
          ['今日用电', k.kwh.toFixed(1) + ' kWh'],
          ['剩余车位', k.free],
        ].map(([l, v]) => (
          <div key={l} style={{ background: '#f3faf8', borderRadius: 6, padding: '6px 8px' }}>
            <div className="muted" style={{ fontSize: 11 }}>
              {l}
            </div>
            <b className="num">{v}</b>
          </div>
        ))}
      </div>
    )
  }
  if (b.type === 'events')
    return (
      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {(b.rows || activeEvents(s)).map((e) => (
          <div
            key={e.id}
            className="row"
            style={{
              background: '#fff',
              border: '1px solid var(--line)',
              borderRadius: 7,
              padding: '6px 8px',
              fontSize: 12.5,
              cursor: 'pointer',
            }}
            onClick={() => runAct('goto:#/events/' + e.id)}
          >
            <AlertStatus e={s.events.find(live => live.id === e.id) || e} />
            <span className="grow">
              {e.title} · <span className="muted">{e.place}</span>
            </span>
            <Icon name="ChevronRight" size={14} />
          </div>
        ))}
      </div>
    )
  if (b.type === 'timeline') {
    const e = s.events.find((x) => x.id === b.id)
    return (
      <div style={{ marginTop: 8, borderLeft: '2px solid var(--sg-200)', paddingLeft: 10 }}>
        {(b.rows || e?.timeline || []).map((t, i) => (
          <div key={i} style={{ fontSize: 12, marginBottom: 5 }}>
            <span className="num" style={{ color: 'var(--sg-600)' }}>
              {t.time}
            </span>{' '}
            <b>[{t.sub ? '处置' : STEPS[t.step]}]</b> {t.actor}：{t.text}
          </div>
        ))}
      </div>
    )
  }
  if (b.type === 'chart') {
    return (
      <div style={{ height: 166, marginTop: 8, background: '#fff', borderRadius: 8, border: '1px solid var(--line)' }}>
        <Chart option={loadOption(b.k || kpis(s), b.strategy ?? s.energy.strategy, 'today', 'compact')} />
      </div>
    )
  }
  if (b.type === 'actions')
    return (
      <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {b.items.map((it) => (
          <button
            key={it.label}
            className={'btn sm ' + (it.pri ? 'pri' : 'ghost')}
            disabled={it.act === 'strategy' && s.energy.strategy}
            onClick={() => runAct(it.act)}
          >
            {it.act === 'strategy' && s.energy.strategy ? '方案已采纳' : it.label}
          </button>
        ))}
      </div>
    )
  if (b.type === 'report')
    return (
      <div className="row" style={{ gap: 6, marginTop: 8 }}>
        <button className="btn sm pri" onClick={() => ui.emit('report', b.report)}>
          <Icon name="FileText" size={14} />
          预览日报
        </button>
        <button className="btn sm ghost" onClick={() => downloadDaily(b.report)}>
          <Icon name="Download" size={14} />
          下载
        </button>
      </div>
    )
  if (b.type === 'suggest')
    return (
      <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {SUGGEST.slice(0, 6).map((q) => (
          <button key={q} className="chip" style={{ cursor: 'pointer' }} onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>
    )
  return null
}

function LayeredReply({ message }) {
  const { detection, time, text, blocks } = message
  const evidence = detection || { name: '历史对话', source: '原始记录', detail: '这条消息未保存当时的检测依据。' }
  return (
    <article className="assistant-reply">
      <section className="assistant-detection">
        <div className="assistant-layer-head">
          <Icon name="ScanLine" size={17} />
          <b>小模型检测结果</b>
          {time && <small>统计时间 {time}</small>}
        </div>
        <div className="assistant-layer-source">
          <strong>{evidence.name}</strong>
          <span>{evidence.source}</span>
        </div>
        <div>{evidence.detail}</div>
      </section>
      <section className="assistant-summary">
        <div className="assistant-layer-head">
          <Icon name="Sparkles" size={17} />
          <b>大模型汇总</b>
          <small>{detection ? '当前来源 · 本地规则' : '历史回答'}</small>
        </div>
        <div>{text}</div>
        {blocks?.map((b, i) => <Block key={i} b={b} />)}
        {detection && !detection.skipReview &&
          <ModelReview text={[detection.name, detection.source, detection.detail].join(' · ')} purpose="汇总" />}
      </section>
    </article>
  )
}

export function ChatPanel({ compact }) {
  const chat = useStore((s) => s.chat)
  const [q, setQ] = useState('')
  const box = useRef(null)
  useEffect(() => {
    const container = box.current
    if (!container) return
    // 长回答从提问与第一层依据开始读，避免自动跳到图表底部。
    const question = container.lastElementChild?.previousElementSibling
    container.scrollTop = question ? question.offsetTop - 12 : 0
  }, [chat])
  const send = () => {
    if (!q.trim()) return
    ask(q.trim())
    setQ('')
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div
        ref={box}
        className="scroll"
        style={{ flex: 1, position: 'relative', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        {!chat.length && (
          <div style={{ textAlign: 'center', padding: '20px 10px' }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 20,
                margin: '0 auto',
                background: 'linear-gradient(135deg,#22a596,#5b8dff)',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
                boxShadow: '0 8px 24px rgba(34,165,150,.35)',
              }}
            >
              <Icon name="Sparkles" size={32} />
            </div>
            <div style={{ fontWeight: 800, fontSize: 17, marginTop: 12 }}>您好，我是园区 AI 助手</div>
            <button type="button" className="assistant-guide" aria-label={layerQuestion} title={layerQuestion} onClick={() => ask(layerQuestion)}>
              <Icon name="ScanLine" size={16} />小模型检测
              <Icon name="ChevronRight" size={15} />
              <Icon name="Sparkles" size={16} />大模型汇总
              <Icon name="CircleHelp" size={15} />
            </button>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 16, alignItems: 'stretch' }}>
              {SUGGEST.map((x) => (
                <button key={x} className="btn" style={{ justifyContent: 'flex-start' }} onClick={() => ask(x)}>
                  <Icon name="MessageSquare" size={14} color="#0a8f80" />
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}
        {chat.map((m) =>
          m.role === 'user' ? (
            <div
              key={m.id}
              style={{
                alignSelf: 'flex-end',
                maxWidth: '82%',
                overflowWrap: 'anywhere',
                background: 'linear-gradient(135deg,#0a8f80,#00796e)',
                color: '#fff',
                padding: '9px 13px',
                borderRadius: '14px 14px 4px 14px',
                fontSize: 13.5,
              }}
            >
              {m.text}
            </div>
          ) : (
            <LayeredReply key={m.id} message={m} />
          ),
        )}
      </div>
      <div style={{ padding: 12, borderTop: '1px solid var(--line)', background: '#fff' }}>
        {chat.length > 0 && (
          <div className="row" style={{ gap: 6, marginBottom: 8, overflowX: 'auto', whiteSpace: 'nowrap' }}>
            {[...SUGGEST.slice(0, 5), layerQuestion].map((x) => (
              <button key={x} className="chip" style={{ cursor: 'pointer', flex: 'none' }} onClick={() => ask(x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        <div
          className="row"
          style={{
            border: '1.5px solid var(--sg-300)',
            borderRadius: 12,
            padding: '4px 4px 4px 12px',
            background: '#fbfefd',
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
            placeholder="请输入问题，如研发中心有哪些告警？"
            style={{ flex: 1, border: 0, outline: 0, background: 'transparent', fontSize: 13.5, padding: '6px 0' }}
          />
          <button className="btn pri" aria-label="发送" disabled={!q.trim()} style={{ borderRadius: 9 }} onClick={send}>
            <Icon name="Send" size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}

const escapeText = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

function reportMarkup(report) {
  const { k, time, date, forecast, maintenance, workCount, workClosed, saved, records } = report
  const cell = 'border-bottom:1px solid #d8e5e3;padding:7px;text-align:left'
  return `<h1 style="color:#00796e;border-bottom:3px solid #00796e;padding-bottom:8px;margin:0 0 6px">${escapeText(PARK_NAME)}运行日报</h1>
<p style="color:#576e7a;font-size:12px;margin:0 0 16px">业务日期 ${escapeText(date)} · 截至 ${escapeText(time)} · 数据来源为园区离线数据集</p>
<h3>一、运行概况</h3><p>在园 ${k.people} 人，其中访客 ${k.visIn} 人。今日累计到访 ${k.visitors} 人。在场车辆 ${k.cars} 辆，已入位 ${k.parked} 辆，剩余 ${k.free} 个车位。设备在线率 ${k.online}%。</p>
<h3>二、能源与碳排</h3><p>今日累计用电 ${k.kwh.toFixed(1)} kWh，较昨日同期 ${trendText(k.deltaKwh)}。按 ${CARBON_FACTOR} kgCO₂/kWh 折算，碳排放约 ${k.carbon.toFixed(2)} tCO₂。当前负荷 ${k.load.toFixed(1)} kW。${escapeText(forecast)}空调用电占 ${PERCENTAGES[0]}%。已记录节电估算 ${Number(saved)} kWh，不含优化方案预计的 ${PLAN_SAVINGS} kWh。</p>
<h3>三、事件与处置</h3><p>${statusSummary(k)}已归档事件平均闭环用时 ${k.avgClose} 分钟。</p>
<table style="width:100%;border-collapse:collapse;font-size:13px"><thead style="background:#eff7f6"><tr>${['发现时间', '事件', '位置', '级别', '进度'].map((n) => `<th style="${cell}">${n}</th>`).join('')}</tr></thead><tbody>
${records.map((row) => `<tr>${row.map((value) => `<td style="${cell}">${escapeText(value)}</td>`).join('')}</tr>`).join('')}</tbody></table>
<h3>四、设备运维</h3><p>今日设备工单共 ${workCount} 单，已闭环 ${workClosed} 单。${escapeText(maintenance)}</p>
<h3>五、值班建议</h3><ul><li>${k.active ? '逐项跟进待处理事件，复核现场反馈与归档记录。' : '对已闭环记录抽查归档材料。'}</li><li>${k.peak > LIMIT ? '重点关注负荷超限风险，复核错峰方案。' : '维持当前负荷监测，定期核对分项用电。'}</li></ul>`
}

export function dailyHtml(s = getState()) {
  return reportMarkup(reportSnapshot(s))
}
export function downloadDaily(report = reportSnapshot(getState())) {
  const blob = new Blob(
    [
      `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>园区运行日报</title><body style="font-family:Microsoft YaHei,sans-serif;max-width:820px;margin:30px auto;line-height:1.8;color:#173247">${reportMarkup(report)}</body></html>`,
    ],
    { type: 'text/html;charset=utf-8' },
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = PARK_NAME + '运行日报-' + SIM_DATE.replaceAll('-', '') + '.html'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function ReportModal() {
  const [report, setReport] = useState(null)
  useEffect(() => ui.on('report', (snapshot) => setReport(snapshot || reportSnapshot(getState()))), [])
  useEffect(() => ui.on('closeReport', () => setReport(null)), [])
  if (!report) return null
  return (
    <>
      <div className="mask" onClick={() => setReport(null)} />
      <div className="modal" style={{ width: 820 }}>
        <div className="modal-h">
          <Icon name="FileText" color="#0a8f80" />
          运行日报<span className="tag purple">{report.date}</span>
          <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => downloadDaily(report)}>
            <Icon name="Download" size={14} />
            下载
          </button>
          <button aria-label="关闭日报" className="hbtn" style={{ color: '#666' }} onClick={() => setReport(null)}>
            <Icon name="X" />
          </button>
        </div>
        <div
          className="modal-b"
          style={{ lineHeight: 1.8, fontSize: 14 }}
          dangerouslySetInnerHTML={{ __html: reportMarkup(report) }}
        />
      </div>
    </>
  )
}

export default function Assistant({ onClose }) {
  const { active, profiles } = useGateway()
  const inDemo = useStore(s => s.inDemo)
  const [mode, choose] = useState('')
  const [clears, reset] = useState(0)
  const provider = !inDemo && providers.find(p => p.id === active)
  const remote = provider && mode === provider.id
  useEffect(() => { choose('') }, [active, inDemo])
  useEffect(() => ui.on('openAI', () => choose('')), [])
  return (
    <>
      <div className="drawer" style={{ width: 480 }}>
        <div
          className="row"
          style={{
            padding: '12px 16px',
            background: 'linear-gradient(90deg,#e9f7f4,#eef4ff)',
            borderBottom: '1px solid var(--line)',
          }}
        >
          <Icon name="Sparkles" size={20} color="#0a8f80" />
          <b style={{ fontSize: 16 }}>园区 AI 助手</b>
          {provider ? (
            <select className="lm-switch" aria-label="助手模式" value={remote ? provider.id : ''} onChange={e => choose(e.target.value)}>
              <option value="">业务查询</option>
              <option value={provider.id}>{provider.label} · 内网</option>
            </select>
          ) : <span className="tag purple">业务查询</span>}
          <button className="link" style={{ marginLeft: 'auto' }} onClick={() => remote ? reset(n => n + 1) : actions.chatClear()}>
            清空
          </button>
          <button className="hbtn" style={{ color: '#4d5f5d' }} aria-label="关闭助手" onClick={onClose}>
            <Icon name="X" size={18} />
          </button>
        </div>
        {remote ? <GatewayQuestion key={clears} provider={provider} generation={profiles[active]} /> : <ChatPanel />}
      </div>
    </>
  )
}
