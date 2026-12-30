// 工单、保养计划共用的小东西
import Icon from '../../components/Icon'

export const TYPES = [['EVENT', '事件处置'], ['PREDICTIVE', '预测性维护'], ['PLANNED', '计划保养'], ['INSPECTION', '巡检']]
const LOOK = { EVENT: ['Bell', 'amber'], PREDICTIVE: ['Activity', 'violet'], PLANNED: ['CalendarCheck', 'teal'], INSPECTION: ['ClipboardCheck', 'blue'] }

export function TypeIcon({ code }) {
  const [name, tone] = LOOK[code] || ['Wrench', 'teal']
  return <span className={'wo-symbol ' + tone} aria-hidden="true"><Icon name={name} size={19} /></span>
}

/** 弹窗底部的取消和提交 */
export function Buttons({ busy, text, onClose, danger }) {
  return (
    <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
      <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
      <button className={'btn ' + (danger ? 'danger' : 'pri')} disabled={busy}>{busy ? '提交中…' : text}</button>
    </div>
  )
}

/** 选人时看得到谁手上活多 */
export const people = (team) =>
  (team || []).map((p) => [p.id, `${p.realName}${p.departmentName ? `（${p.departmentName}）` : ''}，手上 ${p.openCount} 单`])
