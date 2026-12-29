// 楼层页怎么分类、怎么判断设备和房间正不正常
export const GROUPS = [
  ['all', '全部', null],
  ['hvac', '暖通', ['AC', 'AHU', 'FAN', 'PUMP']],
  ['light', '照明', ['LIGHT']],
  ['fire', '消防环境', ['ENV', 'SMOKE']],
  ['sec', '安防门禁', ['CAMERA', 'DOOR', 'GATE', 'PERIMETER']],
  ['power', '电力', ['TRANSFORMER', 'CABINET', 'METER', 'PV_INVERTER', 'BMS', 'PCS', 'CHARGER']],
  ['other', '其他', ['ELEVATOR', 'OTHER']],
]
export const inGroup = (key, device) => GROUPS.find((g) => g[0] === key)[2]?.includes(device.category) ?? true

/** 没划到房间的设备和事件都放这里 */
export const COMMON = 'common'

const RANK = { ok: 0, unknown: 1, warn: 2, offline: 3, danger: 4 }
export const worst = (tones) => tones.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok')

/** ok 正常、unknown 没有读数、warn 维修中、offline 离线、danger 告警 */
export function toneOf(device, events) {
  if (device.displayStatus === 'ALARM' || events.some((e) => e.deviceId === device.id)) return 'danger'
  return { OFFLINE: 'offline', REPAIRING: 'warn', UNKNOWN: 'unknown' }[device.displayStatus] || 'ok'
}
export const isBad = (tone) => ['danger', 'offline', 'warn'].includes(tone)

/** 把一层的设备和事件分到各个房间 */
export function arrange(floor) {
  const devices = floor.devices.map((d) => ({ ...d, tone: toneOf(d, floor.events) }))
  const place = (roomId) => (floor.rooms.some((r) => r.id === roomId) ? roomId : COMMON)
  const fill = (room) => {
    const own = devices.filter((d) => place(d.roomId) === room.id)
    const events = floor.events.filter((e) => place(e.roomId ?? devices.find((d) => d.id === e.deviceId)?.roomId) === room.id)
    return { ...room, devices: own, events, tone: events.length ? 'danger' : worst(own.map((d) => d.tone)) }
  }
  const common = fill({ id: COMMON, name: '公共区域' })
  return { devices, rooms: floor.rooms.map(fill), common: common.devices.length || common.events.length ? common : null }
}

/** 房间卡片上的一句话 */
export function roomWords({ devices, events }) {
  if (events.length) return `${events.length} 条告警`
  const n = (tone) => devices.filter((d) => d.tone === tone).length
  if (!devices.length) return ''
  if (n('danger')) return `${n('danger')} 台告警`
  if (n('offline')) return `${n('offline')} 台离线`
  if (n('warn')) return `${n('warn')} 台维修中`
  if (n('unknown')) return `${n('unknown')} 台没有读数`
  return `${devices.length} 台正常`
}
