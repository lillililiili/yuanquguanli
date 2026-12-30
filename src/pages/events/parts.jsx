// 事件页几处共用的小东西
import Icon from '../../components/Icon'
import { StatusTag } from '../../components/base'
import { dateTime, num } from '../../format'

export const CATEGORIES = [
  ['SECURITY', '安防'], ['FIRE', '消防'], ['ENERGY', '能源'], ['DEVICE', '设备'], ['ENVIRONMENT', '环境'], ['ACCESS', '通行'],
]
const LOOK = {
  ENVIRONMENT: ['Thermometer', '#e5484d'],
  ENERGY: ['Zap', '#f08c2e'],
  SECURITY: ['ShieldAlert', '#7c5cff'],
  FIRE: ['Flame', '#e5484d'],
  DEVICE: ['Wrench', '#3b82f6'],
  ACCESS: ['Car', '#0a8f80'],
}
// 没归档的 8 个状态，按处理顺序排
export const OPEN_STAGES = [
  ['PENDING_ANALYSIS', '待研判'], ['PENDING_NOTIFY', '待通知'], ['PENDING_DISPATCH', '待派单'], ['PENDING_ACCEPT', '待接单'],
  ['EN_ROUTE', '前往现场'], ['HANDLING', '处置中'], ['PENDING_REVIEW', '待复核'], ['PENDING_ARCHIVE', '待归档'],
]

export function CategoryIcon({ code, size = 18, className = 'ico' }) {
  const [name, color] = LOOK[code] || ['Bell', '#738a98']
  return (
    <div className={className} style={{ background: color + '1a', color }}>
      <Icon name={name} size={size} />
    </div>
  )
}

export const placeOf = (e) => [e.buildingName, e.floorName, e.roomName].filter(Boolean).join(' ')

const DIGITS = { kW: 1, kWh: 1, A: 1, kV: 2, Hz: 2 }
/** 触发值和阈值。小数位照 CONTEXT.md 第 4 节，没规定的最多两位 */
export function reading(value, unit) {
  if (value == null) return null
  const v = DIGITS[unit] ? num(value, DIGITS[unit]) : Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  return v + (/^[a-z]/i.test(unit) ? ' ' : '') + (unit || '')
}

export function LevelTag({ e }) {
  return <StatusTag code={e.level} text={e.levelText} />
}

/** 发现到归档用了几分钟 */
export const minutesOf = (e) =>
  e.archivedAt ? Math.max(0, Math.round((new Date(e.archivedAt) - new Date(e.occurredAt)) / 60000)) : null

/** 左边列表里的一条 */
export function EventRow({ e, on, onClick }) {
  return (
    <button className={'al ev-row' + (on ? ' ev-selected' : '')} data-level={e.level} aria-current={on || undefined} onClick={onClick}>
      <CategoryIcon code={e.category} />
      <div className="grow">
        <div className="t">{e.title}</div>
        {placeOf(e) && <div className="p">{placeOf(e)}</div>}
        {e.triggerValue != null && (
          <div className="ev-snapshot"><span>触发值</span><b>{reading(e.triggerValue, e.unit)}</b></div>
        )}
      </div>
      <div className="tm">
        <div>{dateTime(e.occurredAt).slice(5, 16)}</div>
        <StatusTag code={e.status} text={e.statusText} />
      </div>
    </button>
  )
}

/** 现场照片。退回过的，按第几次提交分开，新的在前。logs 是处理过程 */
export function Photos({ files, logs = [] }) {
  if (!files.length) return null
  const returned = logs.filter((l) => l.action === '复核退回').map((l) => new Date(l.happenedAt))
  if (!returned.length) return <Grid files={files} />
  const turns = Map.groupBy(files, (f) => returned.filter((t) => t < new Date(f.attachedAt)).length + 1)
  return [...turns].sort(([a], [b]) => b - a).map(([n, list]) => (
    <div key={n} className="ev-batch"><b>第 {n} 次提交</b><Grid files={list} /></div>
  ))
}

function Grid({ files }) {
  return (
    <div className="ev-photos">
      {files.map((f) => (
        <a key={f.id} href={f.url} target="_blank" rel="noreferrer">
          {f.mimeType.startsWith('image/') ? <img src={f.url} alt={f.fileName} /> : f.fileName}
        </a>
      ))}
    </div>
  )
}
