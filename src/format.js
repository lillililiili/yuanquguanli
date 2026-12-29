// 显示格式。没有值一律显示“—”，不补 0。
const NONE = '—'
const DATE_TIME = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

/** 北京时间 YYYY-MM-DD HH:mm:ss */
export function dateTime(v) {
  if (v == null || v === '') return NONE
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return NONE
  const p = Object.fromEntries(DATE_TIME.formatToParts(d).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`
}

/** 北京时间的日期 YYYY-MM-DD。offset 是往后几天，-1 是昨天 */
export const day = (offset = 0) => dateTime(Date.now() + offset * 86400_000).slice(0, 10)

/** 数字带千分位。digits 是小数位数，见 CONTEXT.md 第 4 节 */
export function num(v, digits = 0) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return NONE
  return Number(v).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** 比昨天多了还是少了，pct 是百分数：↑4.0%、↓1.0%，显示出来是 0.0 就写“持平” */
export function change(pct) {
  const size = num(pct == null ? null : Math.abs(pct), 1)
  if (size === NONE) return NONE
  if (size === '0.0') return '持平'
  return (pct > 0 ? '↑' : '↓') + size + '%'
}

/** 文字 */
export function text(v) {
  return v == null || v === '' ? NONE : String(v)
}

/** 超过 16 位的内部编号只显示前 8 位 */
export function shortId(v) {
  const s = text(v)
  return s.length > 16 ? s.slice(0, 8) : s
}
