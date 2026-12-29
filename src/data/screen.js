import { currentDevices } from './history'
import { equipmentGroups } from './equipment'
import { BUILDINGS } from './park'

// 与运维台账按同一批设备计数。停车场的光伏车棚、充电桩按实际安装位置归类。
export function screenAssets(s) {
  const ledger = currentDevices(s)
  const byLocation = Object.fromEntries([...BUILDINGS.map(b => b.id), 'PK'].map(id =>
    [id, { total: 0, offline: 0, faults: 0 }]))
  for (const row of ledger) {
    const site = byLocation[row.building === '停车场' ? 'PK' : row.bid]
    if (!site) continue
    site.total++
    if (row.status === '离线') site.offline++
    if (row.status === '故障' || row.status === '告警') site.faults++
  }
  const pv = equipmentGroups(ledger, s.events).find(g => g.name === '光伏系统')?.items || []
  const readings = pv.map(d => ({
    id: d.id, location: d.location,
    kw: d.row.status === '离线' ? null : d.metrics.find(m => m.label === '发电功率' && m.unit === 'kW')?.value,
  }))
  const solar = readings.length && readings.every(r => Number.isFinite(r.kw))
    ? readings.reduce((sum, r) => sum + r.kw, 0) : null
  return { byLocation, solar, readings }
}

export function safetyEvent(e) {
  return ['安防','消防'].includes(e.cat) || /门禁|周界|消防|烟感|火灾/.test(e.title)
}

export function eventSite(e) {
  return e.loc?.b === 'PR' ? e.loc.zoneTag : e.loc?.b
}

export function shortAlarm(e) {
  if (/门禁.*离线/.test(e.title)) return '门禁终端离线'
  if (/照明.*异常/.test(e.title)) return '照明异常'
  if (/环境温度过高/.test(e.title)) return '环境温度过高'
  if (/空调机组故障/.test(e.title)) return '空调故障预警'
  if (/火灾风险/.test(e.title)) return '火灾风险预警'
  return e.title.length > 7 ? '1 条待处理告警' : e.title
}
