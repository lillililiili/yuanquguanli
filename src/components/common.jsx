import ParkMetric from './ParkMetric'
import { useState } from 'react'
import Chart, { hexA } from './Chart'
import Icon, { CAT_ICON, CAT_COLOR } from './Icon'
import { AlertStatus } from './AlertStatus'
import { Card, Seg, Mini, Bar, Modal, Switch, Loading, Empty, FilterBar, Pager, SearchBox } from './base'
export { Card, Seg, Mini, Bar, Modal, Switch, Loading, Empty, FilterBar, Pager, SearchBox }
import { STEPS, SIM_DATE, simSec, useStore, useTick, kpis } from '../store'
import { accessAt, CHARGERS, ZONES, SPACE_N } from '../data/access'
import {
  BATTERY_MWH,
  BATTERY_SOC,
  CARBON_FACTOR,
  LIMIT,
  PERCENTAGES,
  PLAN_SAVINGS,
  PV_KWH,
  SECTIONS,
  minuteText,
  splitTotal,
} from '../data/energy'
import { loadOption } from './LoadTrend'

export function Kpi({ illustrated = false, icon, grad, label, value, unit, sub, onClick, detail, id }) {
  const [open, setOpen] = useState(false)
  const activate = onClick || (() => setOpen(true))
  return (
    <>
      <div
        className="card kpi"
        role="button"
        tabIndex={0}
        onClick={activate}
        id={id}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            activate()
          }
        }}
      >
        {illustrated ? (
          <ParkMetric name={icon} />
        ) : (
          <div className="ic" style={{ background: grad }}>
            <Icon name={icon} size={27} />
          </div>
        )}
        <div className="grow">
          <div className="lb">{label}</div>
          <div className="v num">
            {value}
            <small>{unit}</small>
          </div>
          <div className="s">{sub}</div>
        </div>
      </div>
      {open && (
        <KpiDetail
          label={label}
          value={value}
          unit={unit}
          sub={sub}
          detail={detail}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function metricSummary(label, s, k) {
  const time = minuteText(k.minute)
  const energy = (v) => v.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' kWh'
  if (label === '实时负荷')
    return {
      rows: [
        ['负荷上限', LIMIT + ' kW'],
        ['峰值时刻', k.peakTime],
        ['预测峰值', k.peak.toFixed(1) + ' kW'],
      ],
      note: '预测窗口 ' + time + ' – ' + minuteText(k.end) + '，预测值与已记录负荷分开统计。',
      chart: loadOption(k, s.energy.strategy, 'today', 'energy'),
    }
  if (label === '今日用电量')
    return {
      rows: splitTotal(Math.round(k.kwh * 10), PERCENTAGES).map((v, i) => [
        SECTIONS[i] + ' · ' + PERCENTAGES[i] + '%',
        energy(v / 10),
      ]),
      note: '按 00:00 至 ' + time + ' 的分钟负荷曲线积分，并依照分项占比折算。',
    }
  if (label === '今日碳排放')
    return {
      rows: [
        ['用电量', energy(k.kwh)],
        ['折算因子', CARBON_FACTOR + ' kgCO₂/kWh'],
        ['碳排估算', (k.kwh * CARBON_FACTOR).toFixed(1) + ' kgCO₂'],
      ],
      note: '按全园用电量与统一折算因子估算，未单独扣除光伏自用电量。',
    }
  if (label === '光伏发电')
    return {
      rows: [
        ['发电量', energy(PV_KWH)],
        ['市电分摊', energy(k.kwh - PV_KWH)],
        ['总用电量', energy(k.kwh)],
      ],
      note: '按光伏发电量全部自用计算。',
    }
  if (label === '储能 SOC')
    return {
      rows: [
        ['额定容量', BATTERY_MWH + ' MWh'],
        ['剩余电量', ((BATTERY_MWH * BATTERY_SOC) / 100).toFixed(2) + ' MWh'],
        ['运行状态', '待命'],
      ],
      note: '剩余电量为额定容量与荷电状态的乘积，未扣除备用容量。',
    }
  if (label === '节电量估算')
    return {
      rows: [
        ['累计节电量', energy(s.energy.savedKwh)],
        ['折合减碳', (s.energy.savedKwh * CARBON_FACTOR).toFixed(1) + ' kg'],
        ['优化方案预估', energy(PLAN_SAVINGS)],
      ],
      note: '累计值包含既有节能记录与已归档事件的节电估算。优化方案预估单独列示。',
    }
  if (['在园人数', '剩余车位', '充电车位占用'].includes(label)) {
    const ac = accessAt(s.access?.extras || [], simSec())
    const charging = ac.occ.slice(0, CHARGERS).filter(Boolean).length
    if (label === '在园人数')
      return {
        rows: [
          ['员工', k.people - k.visIn + ' 人'],
          ['在园访客', k.visIn + ' 人'],
          ['今日入园', ac.pin + ' 人次'],
          ['今日离园', ac.pout + ' 人次'],
        ],
        note: '在园人数包括日初在园人员，以及截至当前的入园、离园变动。',
      }
    if (label === '充电车位占用')
      return {
        rows: [
          ['充电车位', CHARGERS + ' 个'],
          ['已占用', charging + ' 个'],
          ['剩余', CHARGERS - charging + ' 个'],
        ],
        note: '统计 A 区充电车位占用情况，不判断充电状态。',
      }
    return {
      rows: ZONES.map((z, i) => [
        z + ' 区空闲',
        ac.occ.slice(i * 160, (i + 1) * 160).filter((x) => !x).length + ' 个',
      ]),
      note: '停车场共有 ' + SPACE_N + ' 个车位，含 ' + CHARGERS + ' 个充电车位。',
    }
  }
  if (['今日 AI 安防告警', '告警闭环率'].includes(label)) {
    const ev = s.events.filter((e) => ['安防', '消防', '通行'].includes(e.cat))
    return {
      rows: [
        ['告警总数', ev.length + ' 起'],
        ['已归档', ev.filter((e) => e.archived).length + ' 起'],
        ['待处理', ev.filter((e) => !e.archived).length + ' 起'],
      ],
      note: '统计当日安防、消防和通行三类事件。',
    }
  }
  const descriptions = {
    智能视频: '按园区视频点位台账统计。视频墙优先展示重点区域。',
    'AI 识别算法': '按园区算法目录统计。策略启停不改变目录中的算法种类。',
    周界防区: '按园区周界防区划分统计，同一防区内的多个点位合并计数。',
    今日识别记录: '统计当日通行及安防识别记录。可在识别记录中按时间与点位核查。',
    集成子系统: '按系统类别统计，同一子系统下的多台终端不重复计算。',
  }
  return { note: descriptions[label] || '统计范围为当前园区及所选业务日。' }
}

function KpiDetail({ label, value, unit, sub, detail, onClose }) {
  const s = useStore()
  const sec = useTick(5000)
  const k = kpis(s, sec)
  const { rows = [], note, chart } = detail || metricSummary(label, s, k)
  return (
    <Modal
      title={`指标详情 · ${label}`}
      icon="ChartLine"
      width={chart ? 670 : 510}
      onClose={onClose}
      foot={
        <button className="btn pri" onClick={onClose}>
          关闭
        </button>
      }
    >
      <div className="row" style={{ justifyContent: 'space-between', gap: 14, marginBottom: 16 }}>
        <div>
          <b className="num" style={{ fontSize: 26, color: 'var(--sg-600)' }}>
            {value}
          </b>{' '}
          <span className="muted">{unit}</span>
        </div>
        <div className="muted" style={{ fontSize: 13 }}>
          {sub}
        </div>
      </div>
      {rows.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: rows.length !== 3 ? 'repeat(2,1fr)' : 'repeat(3,1fr)',
            gap: 8,
          }}
        >
          {rows.map(([name, n]) => (
            <div key={name} style={{ background: '#f4f9f8', padding: '10px 12px', borderRadius: 8 }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
                {name}
              </div>
              <b className="num" style={{ fontSize: 15 }}>
                {n}
              </b>
            </div>
          ))}
        </div>
      )}
      {chart && (
        <div style={{ height: 220, marginTop: 12 }}>
          <Chart option={chart} />
        </div>
      )}
      {note && <div style={{ fontSize: 13, lineHeight: 1.65, marginTop: 12 }}>{note}</div>}
      <div className="muted" style={{ fontSize: 12, marginTop: 12 }}>
        业务日期 {SIM_DATE} · 截至 {minuteText(k.minute)}
      </div>
    </Modal>
  )
}
export function AlertRow({ e, onClick, children }) {
  const processed = e.archived || e.step >= 4
  const c = processed ? (e.archived ? '#738a98' : '#078679') : CAT_COLOR[e.cat] || '#0a8f80'
  return (
    <div className="al" data-level={processed ? undefined : e.level} style={processed ? { '--alarm': c } : undefined} onClick={onClick}>
      <div className="ico" style={{ background: hexA(c, 0.1), color: c }}>
        <Icon
          name={
            e.title.includes('照明')
              ? 'Lightbulb'
              : e.title.includes('门禁')
                ? 'Radio'
                : e.title.includes('消防通道')
                  ? 'Flame'
                  : CAT_ICON[e.cat]
          }
          size={18}
        />
      </div>
      <div className="grow">
        <div className="t">{e.title}</div>
        <div className="p">{e.place}</div>
        {children}
      </div>
      <div className="tm">
        {e.time}
        <AlertStatus e={e} />
      </div>
    </div>
  )
}
export function Steps({ e }) {
  return (
    <div className="steps">
      {STEPS.map((s, i) => {
        const t = e.timeline.filter((x) => x.step === i && !x.sub).slice(-1)[0]
        const cls = i <= e.step ? 'done' : i === e.step + 1 ? 'cur' : ''
        return (
          <div key={s} className={'st ' + cls}>
            <div className="c">{i <= e.step ? <Icon name="Check" size={16} /> : i + 1}</div>
            <div className="n">{s}</div>
            <div className="tm">{t ? t.time : ' '}</div>
          </div>
        )
      })}
    </div>
  )
}
export function AiBadge({ children = 'AI' }) {
  return (
    <span className="tag purple">
      <Icon name="Sparkles" size={11} />
      {children}
    </span>
  )
}

export function downloadCSV(name, rows) {
  function field(value) {
    let text = String(value ?? '')
    if (typeof value === 'string' && (/^[\t\r\n]/.test(text) || /^\s*[=+@\-＝＋＠－]/.test(text))) {
      text = "'" + text
    }
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
  }
  const csv = '\ufeff' + rows.map((row) => row.map(field).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// —— 分页 ——
export function usePaged(list, size0 = 10) {
  const [page, setPage0] = useState(1)
  const [size, setSize0] = useState(size0)
  const [loading, setLoading] = useState(false)
  const pages = Math.max(1, Math.ceil(list.length / size))
  const p = Math.min(page, pages)
  const flash = () => {
    setLoading(true)
    setTimeout(() => setLoading(false), 220)
  }
  return {
    rows: list.slice((p - 1) * size, p * size),
    page: p,
    size,
    pages,
    total: list.length,
    loading,
    offset: (p - 1) * size,
    setPage: (n) => {
      setPage0(n)
      flash()
    },
    setSize: (s) => {
      setSize0(s)
      setPage0(1)
      flash()
    },
    reset: () => setPage0(1),
  }
}
export function Sel({ value, onChange, items, label }) {
  return (
    <select
      title={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{
        height: 30,
        borderRadius: 7,
        border: '1px solid var(--line)',
        padding: '0 8px',
        fontSize: 12.5,
        background: '#fff',
      }}
    >
      {items.map((x) => (
        <option key={x}>{x}</option>
      ))}
    </select>
  )
}
