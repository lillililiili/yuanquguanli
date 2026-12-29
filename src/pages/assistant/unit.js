const UNIT = / (件|张|台|分钟|kWh|kW|kg|%)$/
const show = (v) => v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : String(v)

/** 后端把单位写在名称最后（“新增事件 件”），显示时挪到数后面。值是文字的，名称是标题，不动 */
export function split(name, value) {
  const unit = typeof value === 'string' ? null : name.match(UNIT)?.[1]
  if (!unit) return [name, show(value)]
  return [name.replace(UNIT, ''), value == null ? '—' : show(value) + (unit === '%' ? '' : ' ') + unit]
}
