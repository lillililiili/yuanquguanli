// 读数怎么显示。台账和楼层设备共用
import { num, text } from '../../format'

const WORDS = {
  COOL: '制冷', HEAT: '制热', FAN: '送风', LOW: '低速', MID: '中速', HIGH: '高速',
}
/** 只有两种值的测点 */
const TWO = {
  switch: ['关', '开'], door_open: ['关', '开'], video_online: ['无信号', '有信号'], ALARM: ['正常', '报警'], ARMED: ['撤防', '布防'],
}

/** 显示用的小数位：最多两位，去掉末尾的 0 */
const tidy = (v) => (Number.isFinite(Number(v)) ? num(v, Math.min(2, (String(+Number(v).toFixed(2)).split('.')[1] || '').length)) : '—')

export function reading(p, category) {
  if (p.text != null) return { value: WORDS[p.text] || p.text }
  if (p.value == null) return { value: '—' }
  const two = p.code === 'switch' && category === 'CABINET' ? ['分闸', '合闸'] : TWO[p.code]
  if (two) return { value: two[Number(p.value) ? 1 : 0] }
  return { value: tidy(p.value), unit: p.unit }
}

/** 能画曲线的：有数字、不是开关 */
export const isNumber = (p) => p.text == null && !TWO[p.code] && !['mode', 'fan_speed'].includes(p.code)

export function normal({ code, normalMin, normalMax, unit }) {
  if (TWO[code]) return ''
  const u = unit ? ' ' + unit : ''
  if (normalMin != null && normalMax != null) return `${tidy(normalMin)}～${tidy(normalMax)}${u}`
  if (normalMin != null) return `≥ ${tidy(normalMin)}${u}`
  if (normalMax != null) return `≤ ${tidy(normalMax)}${u}`
  return ''
}

/** 偏高、偏低，正常返回空。用完整精度比 */
export function offset({ value, normalMin, normalMax }) {
  if (value == null) return ''
  if (normalMax != null && Number(value) > Number(normalMax)) return '偏高'
  if (normalMin != null && Number(value) < Number(normalMin)) return '偏低'
  return ''
}

/** 设备没在线时，存着的是旧读数，不拿来判断高低 */
export const live = (status) => status !== 'OFFLINE' && status !== 'UNKNOWN'

export const place = (d) => text([d.buildingName, d.floorName, d.roomName].filter(Boolean).join(' · '))

/** 纵轴的起止值，按读数的跨度往外取整 */
export function axisRange(lo, hi) {
  if (lo === hi) return [Math.floor(lo) - 1, Math.ceil(hi) + 1]
  const p = Math.floor(Math.log10(hi - lo))
  const out = (v, round) => +(round(+(v / 10 ** p).toFixed(6)) * 10 ** p).toFixed(Math.max(0, -p))
  return [out(lo, Math.floor), out(hi, Math.ceil)]
}
