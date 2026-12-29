// 大屏上怎么摆、怎么上色。位置按夜景图的像素写，图是 1587×991
export const WIDTH = 1587
export const HEIGHT = 991
export const PARKING = 'PK'

// 楼栋编号 → 横、竖、图标、标签在点的上面(-1)还是下面(1)
export const SPOTS = {
  B1: [421, 158, 'Building2', -1], B2: [921, 239, 'Building2', -1], B3: [1303, 317, 'FlaskConical', -1],
  B4: [246, 514, 'GraduationCap', -1], B5: [569, 622, 'Utensils', 1],
  P1: [1351, 542, 'Zap', -1], E1: [1404, 656, 'BatteryCharging', 1], PK: [1040, 628, 'CircleParking', 1],
}

// 从配电房到各楼的配电路径
export const ROUTES = {
  trunk: [[1348, 567], [1265, 567], [1239, 555], [1184, 555]],
  spine: [[1184, 555], [854, 555], [811, 581], [722, 581], [681, 555]],
  B1: [[681, 555], [633, 507], [547, 507], [493, 472], [438, 472], [438, 413]],
  B2: [[1184, 555], [1170, 490], [1142, 471], [965, 471], [965, 418]],
  B3: [[1184, 555], [1206, 490], [1311, 490], [1311, 442]],
  B4: [[681, 555], [619, 532], [438, 532], [398, 564], [324, 564]],
  B5: [[681, 555], [681, 590], [593, 590]],
  E1: [[1348, 567], [1350, 602], [1404, 602], [1404, 650]],
  PK: [[1184, 555], [1199, 620], [1111, 620]],
}

export const GOOD = '#54f4ce'
export const WARN = '#ffd078'
export const RISK = '#ff8585'
export const INFO = '#68dfff'
export const NONE = '#9bbbd0'
export const loadTone = (kw) => (kw == null ? NONE : kw >= 300 ? '#ffcf77' : kw >= 150 ? '#56ecff' : '#50f4bd')
export const levelTone = (level) => ({ URGENT: '#ff7881', IMPORTANT: '#ffbb67', NORMAL: '#62b8fd' })[level] || '#9cc9d1'
export const EVENT_ICON = { SECURITY: 'ShieldAlert', FIRE: 'Flame', ENERGY: 'Zap', DEVICE: 'Wrench', ENVIRONMENT: 'Thermometer', ACCESS: 'Car' }
export const isSafety = (category) => category === 'SECURITY' || category === 'FIRE'

/** 曲线里第 i 个点。i 为空取现在：最后 5 分钟可能还没收齐，没有就用前一个 */
export const valueAt = (series, i) => {
  if (!series?.length) return null
  return i == null ? (series.at(-1) ?? series.at(-2) ?? null) : (series[i] ?? null)
}
