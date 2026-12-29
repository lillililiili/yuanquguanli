// 园区底图。换图时改这里，再改楼栋的 map_x、map_y、CampusMap.jsx 里的固定点、pages/twin/Focus.jsx 里的楼栋轮廓
import src from '../assets/aerial.jpg'

export const PHOTO = { src, width: 2361, height: 1815, alt: '园区航拍图', note: '航拍图取自国电南瑞 2025 年 ESG 报告，不是本园区的实景，等园区提供航拍图后更换。' }
/** 照片里能看的范围：左边 width 宽，从 top 到底。外面的不显示 */
export const VIEW = { width: 1620, top: 700, height: 1115 }
/** 照片里别家单位的招牌，盖住 */
export const SIGN = { left: 1055, top: 1342, width: 84, height: 26 }

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

/** 地图宽 w、高 h，要看的中心是照片上的 (x, y)，放大 z 倍：照片画多大、放哪。中心会收回到范围内 */
export function frame(w, h, { x, y, z }) {
  const k = Math.max(w / VIEW.width, h / VIEW.height) * z || 1
  const left = clamp(w / 2 - x * k, w - VIEW.width * k, 0)
  const top = clamp(h / 2 - y * k, h - PHOTO.height * k, -VIEW.top * k)
  return { k, left, top, x: (w / 2 - left) / k, y: (h / 2 - top) / k }
}
