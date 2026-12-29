import { describe, expect, it } from 'vitest'
import { frame, PHOTO, VIEW } from './parkImage'
import { placeLabels } from './parkLabels'

const map = { width: 900, height: 480, stem: 18 }
const point = (id, x, y, more) => ({ id, x, y, w: 100, h: 28, rank: 1, ...more })
const boxOf = (p, { below, shift }) => {
  const left = p.x + shift - p.w / 2
  const top = below ? p.y + map.stem + 8 : p.y - map.stem - 8 - p.h
  return { left, right: left + p.w, top, bottom: top + p.h }
}
const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('地图标签', () => {
  it('平时放在点的正上方', () => {
    expect(placeLabels([point('a', 300, 200)], map)).toEqual({ a: { below: false, shift: 0 } })
  })
  it('顶上放不下就放下面，靠边就往里挪', () => {
    expect(placeLabels([point('a', 300, 20)], map).a.below).toBe(true)
    expect(placeLabels([point('a', 20, 200)], map).a.shift).toBe(38)
    expect(placeLabels([point('a', 890, 200)], map).a.shift).toBeLessThan(0)
  })
  it('两个点挨着时标签错开，急的留在上面', () => {
    const points = [point('平常', 300, 200), point('急', 330, 205, { rank: 0 })]
    const got = placeLabels(points, map)
    expect(got.急).toEqual({ below: false, shift: 0 })
    expect(hit(boxOf(points[0], got.平常), boxOf(points[1], got.急))).toBe(false)
  })
  it('让开按钮', () => {
    const button = { left: 0, top: 140, right: 400, bottom: 180 }
    const p = point('a', 300, 200)
    expect(hit(boxOf(p, placeLabels([p], { ...map, blocks: [button] }).a), button)).toBe(false)
  })
})

describe('地图取景', () => {
  it('不露出范围外的照片', () => {
    for (const [w, h] of [[987, 484], [420, 700], [1900, 600]]) {
      for (const view of [{ x: 0, y: 0, z: 1 }, { x: 9999, y: 9999, z: 1 }, { x: 810, y: 1140, z: 3 }]) {
        const { k, left, top } = frame(w, h, view)
        expect(left).toBeLessThanOrEqual(0)
        expect(top).toBeLessThanOrEqual(-VIEW.top * k + 1e-6)
        expect(left + VIEW.width * k).toBeGreaterThanOrEqual(w - 1e-6)
        expect(top + PHOTO.height * k).toBeGreaterThanOrEqual(h - 1e-6)
      }
    }
  })
})
