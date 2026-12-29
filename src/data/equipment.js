import { BATTERY_SOC } from './energy'

// 重点监测按设备点位关联台账。曲线取自同一个场景片段，不随页面刷新产生随机结论。
export const groups = [
  { name: '变压器', icon: 'UtilityPole', ids: ['P1-TR2', 'P1-TR1'] },
  { name: '高低压配电柜', icon: 'PanelsTopLeft', ids: ['P1-HV1', 'P1-HV2', 'P1-CAB1', 'P1-CAB2', 'P1-CAB3'] },
  { name: '储能系统', icon: 'BatteryCharging', ids: ['E1-BMS', 'E1-PCS'] },
  { name: '光伏系统', icon: 'Sun', ids: ['PV-01', 'PV-02'] },
  { name: '暖通设备', icon: 'Fan', ids: ['AHU-3', 'AHU-5', 'AHU-1', 'AHU-2', 'AHU-8', 'AHU-B1'] },
  { name: '充电设施', icon: 'PlugZap', ids: ['EV-01', 'EV-02'] },
]

const readings = (label, unit, data, limit = null, min = false) => {
  const value = data.at(-1)
  const exceeded = limit != null && (min ? value < limit : value > limit)
  return { label, unit, data, value, limit, min, exceeded }
}
const flat = (label, unit, value, limit, min) => readings(label, unit, Array(6).fill(value), limit, min)
const cabinet = {
  'P1-HV1': ['10 kV 进线柜', [69, 72, 71, 75, 74, 76], [10.1, 10.2, 10.2, 10.1, 10.1, 10.2], 100],
  'P1-HV2': ['10 kV 计量柜', [70, 72, 73, 75, 74, 76], [10.1, 10.2, 10.2, 10.1, 10.1, 10.2], 100],
  'P1-CAB1': ['低压进线柜 1AA1', [928, 936, 935, 964, 951, 974], [401, 402, 403, 401, 399, 400], 1500],
  'P1-CAB2': ['低压进线柜 2AA1', [1312, 1348, 1430, 1466, 1522, 1551], [401, 399, 398, 401, 399, 400], 1600],
  'P1-CAB3': ['母联柜 AA-ML', [0, 0, 0, 0, 0, 0], [401, 402, 403, 401, 399, 400], 1500],
}
const fans = {
  'AHU-3': [138, 154, 167, 178, 193, 208],
  'AHU-5': [134, 141, 140, 146, 151, 158],
  'AHU-1': [92, 95, 94, 95, 97, 94],
  'AHU-2': [104, 106, 102, 110, 112, 109],
  'AHU-8': [87, 89, 86, 84, 86, 85],
  'AHU-B1': [102, 98, 96, 97, 99, 101],
}

function inspect(id, room, ahu) {
  if (id === 'P1-TR2') {
    const clear = room?.archived
    return {
      title: '2 号干式变压器',
      mode: '运行中',
      link: room?.id,
      source: '电力监控 · 站房环境',
      stamp: clear ? room.timeline.at(-1).time : room?.time,
      metrics: [
        readings('负载率', '%', clear ? [86, 82, 73, 65, 57, 54] : [73, 75, 74, 78, 83, 86], 80),
        readings('绕组温度', '℃', clear ? [92, 90, 86, 83, 80, 78] : [81, 82, 84, 85, 89, 92], 90),
        readings('室内温度', '℃', clear ? [38.6, 36.2, 33.4, 32.5, 31.6, 31.2] : [33.4, 33.9, 34.7, 35.6, 37.2, 38.6], 35),
      ],
      result: clear ? '复核通过，温度已回落' : '负载偏高，站房散热不足',
      reason: clear ? '排风机恢复运行，室温回到 31.2 ℃，绕组温度降至 78 ℃。' :
        '绕组温度比上周同期高 11 ℃。排风机 F-02 电流为 0 A，室温在 15 分钟内升高了 5.2 ℃。',
      next: clear ? '下一次巡检时复查风机运行记录，跟踪高峰时段的温升。' :
        '请电气运维人员核实通风情况，由值班负责人评估两台变压器的负荷余量。',
    }
  }
  if (id === 'P1-TR1') return {
    title: '1 号干式变压器', mode: '运行中', source: '电力监控',
    metrics: [
      readings('负载率', '%', [50, 51, 53, 52, 53, 54], 80),
      readings('绕组温度', '℃', [68, 69, 70, 69, 70, 71], 90),
      readings('输出电流', 'A', [902, 920, 956, 939, 957, 974], 1500),
    ],
    result: '负载与温升平稳', reason: '负载率在 50% 至 54% 之间，绕组温度没有超过关注值。',
    next: '按计划巡检，留意同一站房的通风情况及两台变压器的负荷差异。',
  }
  if (cabinet[id]) {
    const [title, amps, volts, limit] = cabinet[id]
    const hv = id.startsWith('P1-HV')
    const tie = id === 'P1-CAB3'
    return {
      title, mode: tie ? '分闸' : '合闸', source: '电力监控 · 柜内测温',
      metrics: [
        readings('回路电流', 'A', amps, limit),
        readings('母线电压', hv ? 'kV' : 'V', volts, hv ? 10.7 : 430),
        readings('柜内温度', '℃', tie ? [26, 26, 27, 27, 28, 28] : [29, 30, 31, 30, 31, 32], 40),
      ],
      result: tie ? '母联处于分闸状态' : '供电回路运行平稳',
      reason: tie ? '母线有电压，母联回路电流为 0 A，与当前分闸状态一致。' :
        '回路电流峰值为 ' + Math.max(...amps) + ' A，母线电压波动较小，柜内温度未超过关注值。',
      next: '按计划核对开关状态与运行记录，关注高负荷时段柜内温度变化。',
    }
  }
  if (id === 'E1-BMS') return {
    title: '电池管理系统 BMS', mode: '待命', source: '储能站 · 电池管理系统',
    metrics: [
      readings('最高电池温度', '℃', [27.4, 27.3, 27.1, 27.4, 27.2, 27.1], 35),
      flat('荷电状态 SOC', '%', BATTERY_SOC, 20, true), flat('健康状态 SOH', '%', 96, 80, true),
    ],
    result: '电池温度稳定', reason: '最高电池温度在 27.1 至 27.4 ℃ 之间，荷电状态保持在 ' + BATTERY_SOC + '%。',
    next: '按计划核对电池簇温差及历史告警，关注下次充放电期间的温度变化。',
  }
  if (id === 'E1-PCS') return {
    title: '储能变流器 PCS', mode: '待命', source: '储能站 · 变流器',
    metrics: [
      readings('模块温度', '℃', [29, 29, 28, 28, 27, 27], 45),
      flat('充放电功率', 'kW', 0, 500), readings('直流电压', 'V', [754, 753, 753, 755, 754, 753], 830),
    ],
    result: '变流器待命', reason: '当前没有充放电任务，功率为 0 kW，直流电压保持稳定。',
    next: '下次巡检时对照储能站运行计划，核查变流器的状态记录。',
  }
  if (id.startsWith('PV-')) {
    const roof = id === 'PV-01'
    return {
      title: '光伏逆变器 ' + id, mode: '并网', source: '光伏监控 · 逆变器',
      metrics: [
        readings('发电功率', 'kW', roof ? [46, 49, 44, 41, 43, 42] : [31, 32, 29, 28, 30, 29], roof ? 60 : 40),
        readings('逆变效率', '%', roof ? [97.9, 98.1, 98, 97.8, 98, 98.2] : [97.2, 97.8, 97.5, 97.4, 97.8, 97.9], 95, true),
        readings('机内温度', '℃', roof ? [39, 40, 40, 38, 38, 37] : [36, 37, 36, 35, 36, 35], 55),
      ],
      result: '并网发电正常', reason: '逆变效率高于 95%，发电功率有所波动，未记录到逆变器停机。',
      next: '结合当日光照和同方向组串的发电记录复核输出功率，关注持续偏低的组串。',
    }
  }
  if (id.startsWith('EV-')) {
    const busy = id === 'EV-01'
    return {
      title: '直流充电桩 ' + id, mode: busy ? '充电中' : '空闲', source: '充电管理 · 直流桩',
      metrics: [
        readings('充电功率', 'kW', busy ? [45, 48, 49, 46, 43, 42] : [0, 0, 0, 0, 0, 0], 60),
        readings('接口温度', '℃', busy ? [27, 29, 30, 31, 32, 32] : [24, 24, 23, 23, 23, 22], 45),
        flat('当前故障', '项', 0, 0),
      ],
      result: busy ? '充电过程正常' : '充电桩空闲', reason: busy ? '功率按车辆需求变化，接口温度为 32 ℃，未上报故障。' : '没有充电任务，设备待命且未上报故障。',
      next: '按计划核对充电记录和故障日志，关注接口温度变化及异常中断。',
    }
  }
  const primary = id === 'AHU-3'
  const cleared = primary && ahu?.archived
  const pressure = cleared ? [102, 99, 96, 94, 95, 93] : fans[id]
  const attention = pressure.at(-1) > 150
  return {
    title: '空气处理机组 ' + id, mode: '运行中', source: '楼宇自控 · 暖通维保',
    stamp: cleared ? ahu.timeline.at(-1).time : undefined,
    metrics: [
      readings('过滤器压差', 'Pa', pressure, 150),
      readings('风机电流', 'A', primary && !cleared ? [7.4, 7.5, 8.2, 8.3, 9.1, 9.4] : [7, 7.1, 7.2, 7, 7.1, 7.2], 8.5),
      readings('送风量', 'm³/h', primary && !cleared ? [4760, 4640, 4580, 4330, 4170, 4010] : [4910, 4880, 4920, 4880, 4920, 4900], 4200, true),
    ],
    result: attention ? (primary ? '进风过滤器疑似堵塞' : '过滤器压差略高') : cleared ? '滤网已更换，压差恢复' : '送风状态平稳',
    reason: attention ? (primary ? '压差升至 208 Pa，电流升高，送风量却下降。上次保养已过去 214 天，超期 34 天。' :
      '压差超过关注值 8 Pa，风机电流和送风量仍在参考范围内。') : '过滤器压差低于 150 Pa，风机电流平稳，送风量没有持续下降。',
    next: attention ? (primary ? '请暖通运维人员到 307 空调机房复核滤网和风机，结合现场情况安排检修。' :
      '复查压差记录，排查滤网积尘及压差传感器异常。') : '按保养周期安排巡检，记录过滤器压差和送风量。',
  }
}

export function equipmentGroups(ledger, events) {
  const byPoint = new Map(ledger.filter(d => d.pointId).map(d => [d.pointId, d]))
  const room = events.find(e => e.id === 'EV-1214-031')
  const ahu = events.find(e => e.id === 'EV-1214-033')
  return groups.map(group => {
    const items = group.ids.map(id => {
      const row = byPoint.get(id)
      const check = inspect(id, room, ahu)
      const warning = check.metrics.some(m => m.exceeded)
      return { ...check, id, row, warning, location: row.building + ' · ' + row.floor }
    })
    return { ...group, items, alerts: items.filter(i => i.warning).length }
  })
}
