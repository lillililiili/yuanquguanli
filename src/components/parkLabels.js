// 地图上的标签怎么摆。只算位置，不碰页面
const GAP = 8 // 标签离引线端点、离地图边的距离
const DOT = 9

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const overlap = (a, b) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
const outside = (b, { width, height }) => (b.right - b.left) * (b.bottom - b.top) - overlap(b, { left: 0, top: 0, right: width, bottom: height })

/**
 * 先摆急的（rank 小的）。先试点的上面，压到别的标签、点或按钮就试下面，再试往左右挪一点，选压得最少的。
 * points：[{ id, x, y, w, h, rank }]，x、y 是点在地图上的位置，w、h 是标签的宽高
 * blocks：按钮占的地方 [{ left, top, right, bottom }]
 * 返回 { [id]: { below, shift } }，shift 是标签中心相对点往右挪多少
 */
export function placeLabels(points, { width, height, stem, blocks = [] }) {
  const placed = []
  const result = {}
  const dots = points.map((p) => ({ id: p.id, left: p.x - DOT, right: p.x + DOT, top: p.y - DOT, bottom: p.y + DOT }))
  for (const p of [...points].sort((a, b) => a.rank - b.rank || a.y - b.y)) {
    const reach = Math.max(0, p.w / 2 - GAP) // 再挪引线就接不到标签了
    const inside = clamp(p.x, p.w / 2 + GAP, Math.max(p.w / 2 + GAP, width - p.w / 2 - GAP)) - p.x
    let best = null
    for (const move of [0, -0.5, 0.5, -1, 1]) {
      const shift = clamp(inside + move * reach, -reach, reach)
      for (const below of [false, true]) {
        const left = p.x + shift - p.w / 2
        const top = below ? p.y + stem + GAP : p.y - stem - GAP - p.h
        const box = { left, right: left + p.w, top, bottom: top + p.h }
        const cost = 4 * outside(box, { width, height })
          + 3 * blocks.reduce((sum, b) => sum + overlap(box, b), 0)
          + 2 * placed.reduce((sum, b) => sum + overlap(box, b), 0)
          + 3 * dots.reduce((sum, d) => sum + (d.id === p.id ? 0 : overlap(box, d)), 0)
          + (below ? 6 : 0) + Math.abs(shift - inside) / 10
        if (!best || cost < best.cost) best = { cost, below, shift, box }
      }
    }
    placed.push(best.box)
    result[p.id] = { below: best.below, shift: Math.round(best.shift) }
  }
  return result
}
