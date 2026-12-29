import './AlertStatus.css'

// 告警等级是发现时的属性，列表仅显示当下要处理的环节。
const tones = {
  待研判: 'orange', 待通知: 'orange', 待派单: 'blue', 待处置: 'blue',
  处置中: 'green', 待复核: 'purple', 待归档: 'green', 已归档: 'gray',
}
export const ALERT_STAGES = Object.keys(tones)
const nextStep = ['待研判', '待通知', '待派单', '待处置', '待复核', '待归档', '已归档']

export function alertStage(e) {
  if (e.archived || e.step >= 6 || e.closed) return '已归档'
  if (e.step === 3 && ['accepted', 'arrived'].includes(e.mobile)) return '处置中'
  return nextStep[e.step] || '待研判'
}

export function AlertStatus({ e }) {
  const stage = alertStage(e)
  return <span className={'tag alert-status ' + tones[stage]}>{stage}</span>
}
