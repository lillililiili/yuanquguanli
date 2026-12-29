// 园区夜景图、配电路径和各楼的标签
import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import image from '../../assets/grid-campus.jpg'
import { HEIGHT, NONE, ROUTES, SPOTS, WIDTH, loadTone } from './sites'

const LINES = Object.entries(ROUTES).map(([id, pts]) => {
  let length = 0
  const parts = pts.slice(1).map(([x, y], i) => {
    const [x0, y0] = pts[i]
    const start = length
    length += Math.hypot(x - x0, y - y0)
    return { x0, y0, angle: Math.atan2(y - y0, x - x0), start, end: length }
  })
  return { id, pts, length, parts }
})

/** 流动的箭头。loads 是各楼负荷，没读数的画灰线、没有箭头；storageFlow：1 充电，-1 放电，0 不动 */
function PowerLines({ loads, storageFlow, selected }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const color = (id) => (id === 'E1' ? (storageFlow ? '#50f4bd' : NONE) : id in loads ? loadTone(loads[id]) : '#55ffde')
    const flow = (id) => (id === 'E1' ? storageFlow : id in loads && loads[id] == null ? 0 : 1)
    const base = document.createElement('canvas')
    base.width = WIDTH
    base.height = HEIGHT
    const b = base.getContext('2d')
    b.lineJoin = b.lineCap = 'round'
    for (const { id, pts } of LINES) {
      const on = id === selected
      b.beginPath()
      pts.forEach(([x, y], i) => (i ? b.lineTo(x, y) : b.moveTo(x, y)))
      b.shadowColor = color(id)
      for (const [width, alpha, blur] of [[17, 0.16, 16], [9, 0.55, 10], [on ? 6 : 4, 1, 5], [1.7, 1, 1]]) {
        b.lineWidth = width
        b.globalAlpha = alpha
        b.strokeStyle = width === 1.7 ? '#dcfffd' : color(id)
        b.shadowBlur = blur
        b.stroke()
      }
      b.fillStyle = color(id)
      b.strokeStyle = '#dffffd'
      b.lineWidth = 2
      b.shadowBlur = 12
      b.beginPath()
      b.arc(...pts.at(-1), on ? 9 : 6, 0, Math.PI * 2)
      b.fill()
      b.stroke()
    }
    let raf
    let last = 0
    const frame = (t) => {
      if (!still) raf = requestAnimationFrame(frame)
      if (last && t - last < 33) return
      last = t
      ctx.clearRect(0, 0, WIDTH, HEIGHT)
      ctx.drawImage(base, 0, 0)
      ctx.lineJoin = ctx.lineCap = 'round'
      ctx.shadowBlur = 8
      ctx.lineWidth = 4
      ctx.strokeStyle = '#f3ffff'
      for (const { id, parts, length } of LINES) {
        const way = flow(id)
        if (!way) continue
        ctx.shadowColor = color(id)
        const gap = length / Math.max(1, Math.round(length / 115))
        for (let d = (t * 0.058) % gap; d < length; d += gap) {
          const at = way > 0 ? d : length - d
          const p = parts.find((s) => s.end > at)
          if (!p) continue
          ctx.save()
          ctx.translate(p.x0, p.y0)
          ctx.rotate(p.angle)
          ctx.translate(at - p.start, 0)
          ctx.scale(way, 1)
          ctx.beginPath()
          ctx.moveTo(-8, -6)
          ctx.lineTo(1, 0)
          ctx.lineTo(-8, 6)
          ctx.stroke()
          ctx.restore()
        }
      }
    }
    frame(0)
    return () => cancelAnimationFrame(raf)
  }, [loads, storageFlow, selected])
  return <canvas ref={ref} width={WIDTH} height={HEIGHT} aria-label="配电房到各楼的供电方向" />
}

/** pins：[{ code, name, value, tone }]，只画图上有位置的 */
export default function Campus({ pins, energy, selected, onPick, expanded, setExpanded }) {
  const [zoom, setZoom] = useState(1)
  const [pos, setPos] = useState([0, 0])
  const [labels, setLabels] = useState(true)
  const drag = useRef(null)
  const box = useRef(null)
  const center = () => {
    setZoom(1)
    setPos([0, 0])
  }
  useEffect(center, [selected, expanded])
  const clamp = (x, y, z) => {
    const w = (box.current.clientWidth * (z - 1)) / 2
    const h = (box.current.clientHeight * (z - 1)) / 2
    return [Math.max(-w, Math.min(w, x)), Math.max(-h, Math.min(h, y))]
  }
  const scale = (step) => {
    const z = Math.round(Math.min(2.2, Math.max(1, zoom + step)) * 100) / 100
    setZoom(z)
    setPos(clamp(...pos, z))
  }
  const drop = () => {
    drag.current = null
  }
  const tools = [
    [expanded ? 'Minimize' : 'Maximize', expanded ? '退出地图全屏' : '地图全屏', () => setExpanded(!expanded)],
    [labels ? 'Eye' : 'EyeOff', labels ? '隐藏标签' : '显示标签', () => setLabels(!labels)],
    ['Plus', '放大', () => scale(0.2), zoom >= 2.2],
    ['Minus', '缩小', () => scale(-0.2), zoom <= 1],
    ['LocateFixed', '复位', center],
  ]
  return (
    <div ref={box} className="sc-campus"
      onPointerDown={(e) => {
        if (zoom === 1 || e.target.closest('button')) return
        drag.current = [e.clientX - pos[0], e.clientY - pos[1]]
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => drag.current && setPos(clamp(e.clientX - drag.current[0], e.clientY - drag.current[1], zoom))}
      onPointerUp={drop} onPointerCancel={drop}>
      <div className="sc-map-plane" style={{ transform: `translate(${pos[0]}px,${pos[1]}px) scale(${zoom})`, cursor: zoom > 1 ? 'grab' : 'default' }}>
        <img draggable="false" src={image} alt="园区夜景" />
        {energy && <PowerLines {...energy} selected={selected} />}
        {pins.filter((p) => SPOTS[p.code]).map(({ code, name, value, tone }) => {
          const [x, y, icon, side] = SPOTS[code]
          return (
            <button key={code} data-target={code} aria-pressed={selected === code} onClick={() => onPick(code)}
              className={'sc-pin' + (side > 0 ? ' below' : '') + (selected === code ? ' focus' : '') + (labels ? '' : ' no-pin')}
              aria-label={[name, value].filter(Boolean).join(' ')}
              style={{ left: (x / WIDTH) * 100 + '%', top: (y / HEIGHT) * 100 + '%', '--accent': tone, '--unzoom': 1 / zoom }}>
              <i />
              <span className="sc-label"><b><Icon name={icon} />{name}</b>{value && <strong>{value}</strong>}</span>
            </button>
          )
        })}
      </div>
      <div className="sc-tools">
        {tools.map(([icon, name, fn, disabled]) => (
          <button key={name} title={name} aria-label={name} disabled={disabled} onClick={fn}><Icon name={icon} /></button>
        ))}
      </div>
    </div>
  )
}
