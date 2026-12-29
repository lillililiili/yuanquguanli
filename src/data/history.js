// 历史台账：事件、工单、设备、操作日志、用户（确定性生成，刷新不变）
import { rng, STAFF, BUILDINGS, BUILDING_BY_ID, getFloorPlan } from './park'
import { maskName } from './access'

const pad = n => String(n).padStart(2, '0')
export function dayOf(d) { const dt = new Date(2026, 11, 14 - d); return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}` }
const hm = sec => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec / 60) % 60)}`
const pick = (r, a) => a[Math.floor(r() * a.length)]

// —— 历史事件 ——
const TPL = [
  ['安防', '消防通道车辆占用', ['停车场东侧通道', '研发中心北侧通道', '实验楼后侧通道'], 'DAST-Mamba 视频识别', 'u3', '通知车主挪车，通道恢复畅通'],
  ['安防', '周界区域人员徘徊', ['北侧周界 03 防区', '西侧周界 07 防区', '东侧周界 12 防区'], 'DAST-Mamba 视频识别', 'u3', '巡逻人员到场核实，为外卖配送人员，已劝离'],
  ['安防', '夜间人员异常逗留', ['研发中心 5F 走廊', '综合办公楼 1F 入口大厅', '培训中心 1F 入口大厅'], '视频行为分析', 'u4', '核实为加班人员，已登记'],
  ['消防', '烟感探测器误报', ['职工食堂 1F 后厨', '实验楼 3F 走廊', '综合办公楼 6F 茶水间'], '多模态火灾预警模型', 'u5', '现场复核未发现火情，探测器已复位'],
  ['消防', '消防水压偏低', ['消防泵房', '综合办公楼屋顶水箱'], '物联感知阈值', 'u5', '补压泵启动，水压恢复 0.42MPa'],
  ['能源', '分项用电异常', ['研发中心 3F 空调分表', '实验楼 2F 动力分表', '综合办公楼照明回路'], '分钟级负荷预测偏差', 'u1', '排查为设备未按计划关停，已调整策略'],
  ['能源', '非工作时段用能', ['培训中心 2F 报告厅', '综合办公楼 9F', '研发中心 7F'], '能耗基线比对', 'u6', '物业核实场地使用情况，通知运维人员恢复空闲时段设置'],
  ['设备', '空调机组运行异常', ['研发中心 AHU-2', '综合办公楼 AHU-5', '实验楼 AHU-B1'], 'TCN-GRU 故障诊断', 'u2', '清洗过滤器，运行参数恢复'],
  ['设备', '门禁终端离线', ['研发中心北门', '实验楼 2F 门禁', '培训中心侧门'], '设备心跳监测', 'u4', '重启终端，网络恢复'],
  ['设备', '变压器绕组温度偏高', ['1号配电房 · 2#干式变压器', '1号配电房 · 1#干式变压器'], 'DAST 多源时序分析', 'u1', '电气运维人员复核负荷及通风情况，绕组温度恢复正常'],
  ['环境', 'CO₂ 浓度超标', ['培训中心 3F 培训室', '综合办公楼 8F 会议室'], '环境传感器', 'u2', '暖通运维人员复核新风系统，CO₂ 浓度恢复正常'],
  ['环境', '站房湿度偏高', ['1号配电房 · 变压器室', '储能站 · 储能舱'], '环境传感器', 'u2', '复核温湿度记录，除湿后读数恢复正常'],
  ['通行', '车辆超时停放', ['B 区 046 车位', 'C 区 112 车位', 'A 区 018 充电车位'], '车位地磁 + 车牌识别', 'u3', '已登记超时停放，车辆已离场'],
  ['通行', '疑似尾随通行', ['主入口人行闸机', '东侧人行闸机'], '人行闸机 + 视频融合', 'u4', '核查为同行员工，已提醒规范通行'],
  ['照明', '公共区照明未按时关闭', ['研发中心 1F 入口大厅', '停车场 C 区'], '照明回路监测', 'u6', '物业核对使用时段，通知运维人员复查照明时控设置'],
]
let HE
export function histEvents() {
  if (HE) return HE
  const r = rng(31415); HE = []
  for (let d = 1; d <= 30; d++) {
    const dt = new Date(2026, 11, 14 - d), wk = dt.getDay(), ds = dayOf(d)
    const n = (wk === 0 || wk === 6 ? 3 : 6) + Math.floor(r() * 6)
    const day = []
    for (let i = 0; i < n; i++) {
      const tp = pick(r, TPL), phase = r()
      const lv = r() < 0.1 ? '紧急' : r() < 0.45 ? '重要' : '一般'
      const mins = lv === '紧急' ? 8 + Math.floor(r() * 18) : 12 + Math.floor(r() * 50)
      // 夜间事件落在夜间，最晚发现时间须为当天闭环留出完整处置时长。
      const night = /夜间|非工作时段|未按时关闭/.test(tp[1])
      const start = night ? 20 * 3600 : 0
      const at = start + Math.floor(phase * (86400 - start - mins * 60))
      const ai = !/阈值|心跳|地磁|传感器|监测/.test(tp[3]) || r() < 0.4
      day.push({ date: ds, at, cat: tp[0] === '照明' ? '能源' : tp[0], title: tp[1], place: pick(r, tp[2]), source: tp[3], ai, assignee: tp[4], result: tp[5], level: lv, minutes: mins, review: r() < 0.97 ? 'AI 复核通过' : '人工复核通过' })
    }
    day.sort((a, b) => a.at - b.at).forEach((e, i) => { e.id = `EV-${ds.slice(5).replace('-', '')}-${pad(i + 1).padStart(3, '0')}`; e.time = hm(e.at); e.closed = hm(e.at + e.minutes * 60) })
    HE.push(...day.reverse())
  }
  return HE
}

// —— 工单 ——
const PLAN = [
  ['计划保养', '空调机组季度保养', '暖通', 'u2'],
  ['巡检', '变压器红外测温', '电气', 'u1'],
  ['巡检', '消火栓与灭火器月检', '消防', 'u5'],
  ['巡检', '配电房日常巡检', '电气', 'u1'],
  ['巡检', '周界巡检', '安防', 'u3'],
  ['巡检', '电梯月检', '设备', 'u6'],
  ['计划保养', '新风过滤网更换', '暖通', 'u2'],
  ['巡检', '屋顶光伏组件巡检', '电气', 'u1'],
  ['巡检', '门禁道闸巡检', '安防', 'u4'],
]
const planLocation = (type, original) => {
  if (type === '变压器红外测温' || type === '配电房日常巡检') return '1号配电房'
  if (type === '屋顶光伏组件巡检') return '实验楼屋顶'
  if (type === '周界巡检') return '园区周界'
  if (type === '门禁道闸巡检') return '主入口'
  if (type === '电梯月检' || type === '新风过滤网更换' || type === '空调机组季度保养') {
    return original.floors > 1 ? original.name : '综合办公楼'
  }
  return original.name
}
let WO
export function histOrders() {
  if (WO) return WO
  const r = rng(27182); WO = []
  histEvents().forEach(e => WO.push({ id: 'WO-' + e.id.slice(3), type: '事件处置', title: e.title, place: e.place, cat: e.cat, assignee: e.assignee, status: '已完成', created: `${e.date} ${e.time}`, done: `${e.date} ${e.closed}`, minutes: e.minutes, src: e.id, sat: 4 + (r() < 0.8 ? 1 : 0) }))
  for (let d = 0; d <= 30; d++) {
    const ds = dayOf(d), n = 2 + Math.floor(r() * 4)
    for (let i = 0; i < n; i++) {
      const p = pick(r, PLAN), at = 8 * 3600 + Math.floor(r() * (d === 0 ? 6.3 : 8) * 3600)
      const status = d > 0 ? (r() < 0.96 ? '已完成' : '已关闭') : at < 12.5 * 3600 ? '已完成' : r() < 0.5 ? '处理中' : '待接单'
      const mins = 25 + Math.floor(r() * 90)
      WO.push({ id: `WO-${ds.slice(5).replace('-', '')}-P${pad(i + 1)}`, type: p[0], title: p[1], place: planLocation(p[1], pick(r, BUILDINGS)), cat: p[2], assignee: p[3], status, created: `${ds} ${hm(at)}`, done: status === '已完成' || status === '已关闭' ? `${ds} ${hm(at + mins * 60)}` : '—', minutes: status === '已完成' ? mins : null, sat: status === '已完成' ? 4 + (r() < 0.85 ? 1 : 0) : null })
    }
  }
  WO.sort((a, b) => b.created.localeCompare(a.created))
  return WO
}

// —— 设备台账（1,278 台）——
const DEV = [['智能摄像机', 'CAM', 186, ['海康威视 DS-2CD3T87', '大华 DH-IPC-HFW5449']], ['门禁终端', 'ACS', 64, ['海康 DS-K1T671', '熵基 ProFace X']], ['智能电表', 'MTR', 236, ['威胜 DTZ341', '林洋 DTZY71']], ['空调末端', 'FCU', 312, ['格力 FP-102', '美的 MKT-136']], ['智能照明控制器', 'LGT', 280, ['施耐德 KNX-8', 'ABB SA/S8']], ['环境传感器', 'ENV', 96, ['建大仁科 RS-CO2', '盛思锐 SEN55']], ['空气处理机组', 'AHU', 42, ['开利 39G', '约克 YMA']], ['干式变压器', 'TR', 6, ['顺特 SCB13-1250']], ['排风机', 'FAN', 24, ['德通 DTF-6']], ['低压配电柜', 'LV', 32, ['正泰 GCS', '施耐德 Blokset']]]
// 资产编号沿用首次建账时的编号。安装地点、现用设备类别和孪生点位单独维护。
const stationBindings = {
  'P1-TR-001': ['P1-TR1'],
  'P1-TR-002': ['P1-TR2'],
  'P1-TR-003': ['P1-HV1', 'HV', '高压开关柜'],
  'P1-TR-004': ['P1-HV2', 'HV', '高压开关柜'],
  'P1-TR-005': ['E1-BMS', 'BMS', '电池管理系统'],
  'P1-TR-006': ['E1-PCS', 'PCS', '储能变流器'],
  'P1-FAN-001': ['P1-FAN1'],
  'P1-FAN-002': ['P1-FAN2'],
  'P1-ENV-006': ['P1-ENV1'],
  'P1-ENV-009': ['E1-ENV'],
  'P1-ENV-016': ['P1-SMK1', 'SMK', '感烟探测器'],
  'P1-ENV-017': ['E1-SMK', 'SMK', '烟温复合探测器'],
  'P1-CAM-008': ['P1-CAM1'],
  'P1-CAM-009': ['E1-CAM'],
  'P1-ACS-019': ['P1-DOOR'],
  'P1-MTR-005': ['P1-MTR'],
  'P1-LV-001': ['P1-CAB1'],
  'P1-LV-002': ['P1-CAB2'],
  'P1-LV-003': ['P1-CAB3'],
}

function assignSites(rows) {
  const points = new Map(['P1', 'E1'].flatMap((bid) =>
    getFloorPlan(bid, 1).devices.map((device) => [device.id, { ...device, bid }])
  ))
  // 专用站房仅保留室内图中的设备。普通楼层设备按同类资产分布补齐。
  const floors = BUILDINGS.filter((b) => b.floors > 1).flatMap((b) =>
    Array.from({ length: b.floors }, (_, i) => ({ building: b.name, bid: b.id, floor: i + 1 + 'F' }))
  )
  const counts = new Map()
  const key = (site, code) => site.bid + '/' + site.floor + '/' + code
  const count = (site, code) => counts.get(key(site, code)) || 0
  const record = (row) => counts.set(key(row, row.code), count(row, row.code) + 1)
  rows.filter((row) => row.bid !== 'P1').forEach(record)
  for (const row of rows) {
    if (row.bid !== 'P1') continue
    const binding = stationBindings[row.id]
    if (binding) {
      const [pointId, code, name] = binding
      const point = points.get(pointId)
      const site = BUILDING_BY_ID[point.bid]
      Object.assign(row, { pointId, bid: site.id, building: site.name, floor: point.room })
      if (code) Object.assign(row, { code, name, model: point.name })
      else if (point.type === 'env') row.model = point.name
      else if (point.type === 'cab' || point.type === 'fan') row.model += ' · ' + point.name
      continue
    }
    const location = floors.reduce((best, site) =>
      count(site, row.code) < count(best, row.code) ? site : best
    )
    Object.assign(row, location)
    record(row)
  }
}

let DV
export function devices() {
  if (DV) return DV
  const r = rng(16180); DV = []
  const offlineAt = new Set([17, 233, 401, 588, 690, 812, 977, 1150])
  DEV.forEach(([name, code, n, models]) => {
    for (let i = 1; i <= n; i++) {
      const b = code === 'TR' || code === 'LV' || code === 'FAN' && i <= 4 ? BUILDINGS.find(x => x.id === 'P1') : pick(r, BUILDINGS.filter(x => x.id !== 'E1'))
      const fl = b.floors > 1 ? 1 + Math.floor(r() * b.floors) : 1
      const idx = DV.length
      const y = 2021 + Math.floor(r() * 5), m = 1 + Math.floor(r() * 12)
      const st = offlineAt.has(idx) ? '离线' : r() < 0.006 ? '维修中' : '在线'
      DV.push({ id: `${b.id}-${code}-${String(i).padStart(3, '0')}`, name, code, model: pick(r, models), building: b.name, bid: b.id, floor: b.id === 'P1' ? '—' : fl + 'F', status: st, installed: `${y}-${pad(m)}`, maint: dayOf(Math.floor(r() * 90)), health: st === '离线' ? null : Math.round(100 - Math.pow(r(), 2) * 24) })
    }
  })
  // 台账保留原有资产编号，业务点位通过 pointId 关联，不重复计数。
  const link = (row, pointId, bid, floor) => Object.assign(row, {
    pointId, bid, building: BUILDINGS.find(b => b.id === bid).name, floor, id: row.id.replace(/^[^-]+/, bid)
  })
  link(DV[233], 'B2-F1-DOOR1', 'B2', '1F')
  const units = DV.filter(device => device.code === 'AHU')
  for (const [i, pointId, bid, floor, health] of [
    [0, 'AHU-1', 'B2', '1F', 96], [1, 'AHU-2', 'B2', '2F', 90], [2, 'AHU-3', 'B2', '3F', 71],
    [4, 'AHU-5', 'B1', '5F', 82], [7, 'AHU-8', 'B1', '8F', 97], [8, 'AHU-B1', 'B3', '1F', 94]
  ]) {
    link(units[i], pointId, bid, floor)
    units[i].health = health
    if (pointId === 'AHU-3') units[i].maint = dayOf(214)
  }
  assignSites(DV)
  // 同一电表关联的发电或充电设备不再单独增加接入设备数，保留原有资产与维保记录。
  const circuits = {
    'B3-MTR-044': ['PV-01', '实验楼', '屋顶光伏', '光伏逆变器'],
    'B1-MTR-056': ['PV-02', '停车场', '光伏车棚', '光伏逆变器'],
    'B1-MTR-039': ['EV-01', '停车场', 'A 区充电站', '直流充电桩'],
    'B1-MTR-019': ['EV-02', '停车场', 'A 区充电站', '直流充电桩'],
  }
  for (const row of DV) {
    if (!circuits[row.id]) continue
    const [pointId, building, floor, target] = circuits[row.id]
    Object.assign(row, { pointId, building, floor, target })
  }
  return DV
}

// 共享工作台、在线率和设备台账，按同一时点处理工单完成与点位恢复。
export function currentDevices(s) {
  const maintenance = Object.values(s.maintenanceOrders || {})
  const completed = new Map(maintenance.filter(x => x.deviceId && x.done).map(x => [x.deviceId, x.done.slice(0,10)]))
  const ahu = s.events.find(e => e.id === 'EV-1214-033')
  const door = s.events.find(e => e.id === 'EV-1214-027')
  const room = s.events.find(e => e.id === 'EV-1214-031')
  return devices().map(d => {
    const row = { ...d }
    const override = s.devices?.[d.id] || (d.pointId && s.devices?.[d.pointId])
    if (room && (room.loc?.dev === d.pointId || room.relDevs?.includes(d.pointId)) && d.pointId) {
      row.status = room.archived ? '在线' : '告警'
      if (room.archived && d.pointId === 'P1-FAN2') row.maint = dayOf(0)
    }
    if (d.pointId === 'AHU-3' && ahu) {
      row.status = ahu.archived ? '在线' : '告警'
      if (ahu.archived) { row.maint = dayOf(0); row.health = 96 }
    }
    if (d.pointId === 'B2-F1-DOOR1' && door) {
      row.status = door.archived ? '在线' : '离线'
      if (door.archived) { row.maint = dayOf(0); row.health = 93 }
      else row.lastReported = dayOf(0) + ' ' + door.time
    }
    if (completed.has(d.id)) row.maint = completed.get(d.id)
    if (override === 'offline') row.status = '离线'
    if (override === 'alarm') row.status = '告警'
    if (override === 'normal') row.status = '在线'
    if (row.status === '离线') row.health = null
    return row
  })
}

// 历史记录与角色管理共用默认权限。后续调整的工作区权限不追溯改写已归档操作人。
export const MODULES = [
  '综合态势', '数字孪生', '事件中心', '能源管理', '智慧安防', '通行管理',
  '设备运维', '设备远程控制', '访客审批', '数据导出', '系统管理',
]
export const ROLE_DEF = {
  超级管理员: MODULES,
  园区领导: ['综合态势', '数字孪生', '事件中心', '能源管理', '智慧安防', '通行管理', '设备运维', '数据导出'],
  值班调度: ['综合态势', '数字孪生', '事件中心', '能源管理', '智慧安防', '通行管理', '设备运维', '设备远程控制', '数据导出'],
  运维人员: ['数字孪生', '事件中心', '设备运维', '设备远程控制'],
  安保人员: ['事件中心', '智慧安防', '通行管理'],
  访客审批员: ['通行管理', '访客审批'],
  只读用户: ['综合态势'],
}
export const ROLES = Object.keys(ROLE_DEF)
const accountIds = {u1:'zhangwei', u2:'liqiang', u3:'wanglei', u4:'liuyang', u5:'chengang', u6:'zhaomin'}
const departments = {
  园区领导: ['综合办公室', '能源管理部', '运维中心'],
  值班调度: ['园区值班室', '运维中心', '能源管理部'],
  运维人员: ['运维中心', '能源管理部', '信息通信部'],
  安保人员: ['安保中队', '消防控制室'],
  访客审批员: ['综合办公室', '物业服务中心'],
  只读用户: ['综合办公室', '信息通信部', '财务资产部'],
}

function baseAccounts() {
  const r = rng(4242)
  const accounts = [{ id: 'admin', name: '系统管理员', dept: '信息通信部', role: '超级管理员', phone: '139****0001', on: true }]
  for (const member of STAFF) {
    // 保留原始编号与后续账号种子序列。
    r()
    const role = /安保|消防/.test(member.role) ? '安保人员' : member.role === '物业主管' ? '访客审批员' : '运维人员'
    accounts.push({ id: accountIds[member.id], name: member.name, dept: member.team, role, phone: member.phone, on: true })
  }
  for (let i = 0; i < 79; i++) {
    const name = maskName(r).replace('*', '')
    const role = i < 3 ? '园区领导' : i < 9 ? '值班调度' : pick(r, ['运维人员', '运维人员', '安保人员', '访客审批员', '只读用户'])
    const dept = pick(r, departments[role])
    const phone = '1' + (3 + Math.floor(r() * 6)) + Math.floor(r() * 10) + '****' + String(1000 + Math.floor(r() * 9000))
    const on = r() > 0.05
    const days = Math.floor(r() * 12)
    const time = hm(7 * 3600 + Math.floor(r() * (days ? 12 : 7.3) * 3600))
    accounts.push({ id: 'u' + (1001 + i), name, dept, role, phone, on, initialLogin: { date: dayOf(days), time: time + ':00' } })
  }
  return accounts
}

// 每项操作单独指定岗位与所需权限。相同模块下的审批、导出和设备控制不能混用权限。
const dispatch = ['值班调度']
const OPS = [
  ['登录系统', '系统', '登录', [], ['admin', 'zhaomin', 'zhangwei', 'liuyang', 'liqiang', 'chengang']],
  ['审批访客预约', '访客管理', '审批', ['访客审批'], ['zhaomin', 'admin']],
  ['核对空调温度设定', '设备控制', '查看', ['设备远程控制'], ['liqiang', ...dispatch]],
  ['导出通行记录', '通行管理', '导出', ['通行管理', '数据导出'], dispatch],
  ['派单至运维人员', '事件中心', '派单', ['事件中心'], dispatch],
  ['复核已处置事件', '事件中心', '复核', ['事件中心'], dispatch],
  ['查看照明分项能耗', '能源管理', '查看', ['能源管理'], dispatch],
  ['查看烟火识别配置', '智慧安防', '查看', ['智慧安防'], ['chengang', ...dispatch]],
  ['查看视频回放', '智慧安防', '查看', ['智慧安防'], ['wanglei', 'liuyang', 'chengang']],
  ['核对用户角色', '系统管理', '查看', ['系统管理'], ['admin']],
  ['生成运行日报', 'AI 助手', '查看', ['综合态势'], dispatch],
  ['查看门禁通行记录', '通行管理', '查看', ['通行管理'], ['liuyang', 'wanglei']],
  ['查看低碳优化方案', '能源管理', '查看', ['能源管理'], dispatch],
  ['查看子系统接入状态', '设备运维', '查看', ['设备运维'], ['zhangwei', 'liqiang', ...dispatch]],
]

let archive
function getArchive() {
  if (archive) return archive
  const accounts = baseAccounts()
  const permitted = OPS.map(([text, sys, kind, permissions, owners]) => {
    const actors = owners.flatMap(owner => accounts.filter(user =>
      user.on && (user.id === owner || user.role === owner) &&
      permissions.every(permission => ROLE_DEF[user.role].includes(permission))
    ))
    return { text, sys, kind, actors }
  })
  const logs = []
  const append = (date, time, user, op, ok) => {
    const index = accounts.indexOf(user)
    logs.push({
      date, time, account: user.id, user: (user.id === 'admin' ? '管理员' : user.name) + ' ' + user.id,
      text: op.text, sys: op.sys, kind: op.kind,
      ip: '10.37.' + (12 + Math.floor(index / 24)) + '.' + (86 + index % 24 * 7), ok,
    })
  }
  const r = rng(99173)
  for (let d = 0; d <= 14; d++) {
    const date = dayOf(d), n = 60 + Math.floor(r() * 50)
    const first = new Map()
    for (let i = 0; i < n; i++) {
      const at = 6 * 3600 + Math.floor(r() * (d === 0 ? 8 * 3600 + 25 * 60 : 16 * 3600))
      const op = pick(r, permitted)
      const user = pick(r, op.actors)
      const time = hm(at) + ':' + pad(Math.floor(r() * 60))
      const ok = r() < 0.985
      append(date, time, user, op, ok)
      if (ok && (!first.has(user) || time < first.get(user).time)) first.set(user, { time, at, kind: op.kind })
    }
    for (const [user, entry] of first) {
      if (entry.kind !== '登录') append(date, hm(entry.at - 120) + ':00', user, permitted[0], true)
    }
  }
  const seen = new Set(logs.filter(x => x.kind === '登录' && x.ok).map(x => x.account))
  for (const user of accounts) {
    if (!seen.has(user.id) && user.on && user.initialLogin) {
      append(user.initialLogin.date, user.initialLogin.time, user, permitted[0], true)
    }
  }
  logs.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  const latest = new Map()
  for (const row of logs) {
    if (row.ok && row.kind === '登录' && !latest.has(row.account)) latest.set(row.account, row.date + ' ' + row.time.slice(0, 5))
  }
  archive = {
    logs,
    accounts: accounts.map(({ initialLogin, ...user }) => ({ ...user, last: latest.get(user.id) || '—' })),
  }
  return archive
}
export function opLogs() { return getArchive().logs }
export function users() { return getArchive().accounts }
