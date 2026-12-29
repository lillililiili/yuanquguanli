import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { PHOTO, SIGN, frame } from './parkImage'
import { placeLabels } from './parkLabels'
import './ParkMap.css'

const MAX_ZOOM = 3.5
const RANK = { hot: 0, mid: 1 }
const CONTROLS = '.park-select, .park-key, .park-full, .map-layers, .map-ctl, .park-credit'

/**
 * 园区图：底图、缩放、拖动、全屏、图层按钮、点位。只管显示，数由 CampusMap 给。
 * points：[{ id, x, y, label, icon, tone, detail, hint, onClick }]
 *   x、y 是照片上的像素；tone 是 hot 急、mid 要注意、camera 摄像机、off 没接入；没有 onClick 的不能点
 * y 是没拖动时看照片的哪个高度；buildings 是左上角菜单里的楼栋，有 onSelect 才列
 */
export default function ParkMap({ name, layers, layer, onLayer, points, legend, y = 1140, buildings = [], onSelect, twin, children }) {
  const root = useRef(null)
  const drag = useRef(null)
  const [[w, h], setSize] = useState([0, 0])
  const [moved, setMoved] = useState(null) // 拖动或放大以后看哪里
  const [labels, setLabels] = useState({})
  const [panel, setPanel] = useState('')
  const [plain, setPlain] = useState(false)
  const [full, setFull] = useState(false)
  const now = moved || { x: 810, y, z: 1 }
  const view = frame(w, h, now)
  const { k, left, top } = view
  const stem = Math.round(Math.max(14, Math.min(window.innerWidth * 0.0115, 27)))
  const shown = plain || !w ? [] : points.map((p) => ({ ...p, left: left + p.x * k, top: top + p.y * k }))
    .filter((p) => p.left >= 0 && p.left <= w && p.top >= 0 && p.top <= h)

  useLayoutEffect(() => {
    const seen = new ResizeObserver(() => setSize([root.current.clientWidth, root.current.clientHeight]))
    seen.observe(root.current)
    setSize([root.current.clientWidth, root.current.clientHeight])
    return () => seen.disconnect()
  }, [])

  // 量出标签的宽高再摆，量完才画到屏幕上，不会闪
  useLayoutEffect(() => {
    const base = root.current.getBoundingClientRect()
    const blocks = [...root.current.querySelectorAll(CONTROLS)].map((el) => {
      const r = el.getBoundingClientRect()
      return { left: r.left - base.left, right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top }
    })
    const next = placeLabels(shown.map((p) => {
      const el = root.current.querySelector(`[data-spot="${p.id}"] .park-title`)
      return { id: p.id, x: p.left, y: p.top, w: el.offsetWidth, h: el.offsetHeight, rank: RANK[p.tone] ?? 2 }
    }), { width: w, height: h, stem, blocks })
    setLabels((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
  })

  useEffect(() => {
    const onDown = (e) => e.target.closest('.park-pop, .park-select, .park-credit') || setPanel('')
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (panel) setPanel('')
      else setFull(false)
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [panel])

  useEffect(() => {
    const main = full && root.current.closest('.main')
    if (!main) return
    const saved = main.style.overflow
    main.style.overflow = 'hidden'
    return () => {
      main.style.overflow = saved
    }
  }, [full])

  // dx、dy 是鼠标离地图中心多远，放大缩小时鼠标指着的地方不动
  const zoom = (factor, dx = 0, dy = 0) => {
    const z = Math.min(MAX_ZOOM, now.z * factor)
    if (z <= 1) return setMoved(null)
    setMoved({ z, x: view.x + (dx / k) * (1 - now.z / z), y: view.y + (dy / k) * (1 - now.z / z) })
  }
  const fromCenter = (e) => {
    const r = root.current.getBoundingClientRect()
    return [e.clientX - r.left - w / 2, e.clientY - r.top - h / 2]
  }
  const onWheel = useRef(null)
  onWheel.current = (e) => {
    // 缩到头了就让页面照常滚动
    if (e.ctrlKey || e.metaKey || (e.deltaY > 0 ? now.z <= 1 : now.z >= MAX_ZOOM)) return
    e.preventDefault()
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, ...fromCenter(e))
  }
  useEffect(() => {
    const surface = root.current.querySelector('.park-pan')
    const wheel = (e) => onWheel.current(e)
    surface.addEventListener('wheel', wheel, { passive: false })
    return () => surface.removeEventListener('wheel', wheel)
  }, [])
  const pan = (e) => {
    const d = drag.current
    if (d) setMoved({ z: now.z, x: d.x - (e.clientX - d.fromX) / k, y: d.y - (e.clientY - d.fromY) / k })
  }

  return (
    <div ref={root} role="region" aria-label="园区地图"
      className={`park-map layer-${layer}${full ? ' park-expanded' : ''}${twin ? ' park-twin' : ''}`}>
      <div className="park-pan" style={{ cursor: 'grab' }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { fromX: e.clientX, fromY: e.clientY, x: view.x, y: view.y }
        }}
        onPointerMove={pan}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={(e) => (now.z > 2.8 ? setMoved(null) : zoom(1.5, ...fromCenter(e)))}>
        <img className="park-img" alt={PHOTO.alt} draggable={false} src={PHOTO.src}
          style={{ width: PHOTO.width * k, height: PHOTO.height * k, left, top }} />
        <span className="park-sign" aria-hidden="true"
          style={{ width: SIGN.width * k, height: SIGN.height * k, left: left + SIGN.left * k, top: top + SIGN.top * k }} />
        <div className="park-atmosphere" />
      </div>
      {shown.map((p) => {
        const Tag = p.onClick ? 'button' : 'div'
        const at = labels[p.id] || { below: false, shift: 0 }
        return (
          <Tag key={p.id} data-spot={p.id} title={p.hint} onClick={p.onClick}
            className={`park-point${p.tone ? ' ' + p.tone : ''}${at.below ? ' below' : ''}`}
            style={{ left: p.left, top: p.top, '--shift': at.shift + 'px', '--stem': stem + 'px' }}>
            <span className="park-title">
              <Icon name={p.icon} size={15} strokeWidth={1.9} />
              {p.label}
              {p.detail && <b>{p.detail}</b>}
            </span>
            <i className="park-stem" />
            <i className="park-dot" />
          </Tag>
        )
      })}
      <div className="park-bar">
        <button className="park-select" aria-expanded={panel === 'menu'} onClick={() => setPanel(panel === 'menu' ? '' : 'menu')}>
          <Icon name="MapPin" size={18} color="#008c7c" />
          <span>{name}</span>
          <Icon name={panel === 'menu' ? 'ChevronUp' : 'ChevronDown'} size={14} />
        </button>
        {legend && !plain && <span className="park-key">{legend}</span>}
      </div>
      {panel === 'menu' && (
        <div className="park-pop park-menu">
          <button onClick={() => {
            setPlain(!plain)
            setPanel('')
          }}>
            <Icon name={plain ? 'Eye' : 'EyeOff'} />{plain ? '显示点位' : '隐藏点位'}
          </button>
          {onSelect && buildings.length > 0 && <div className="park-divider" />}
          {onSelect && buildings.map((b) => (
            <button key={b.id} onClick={() => onSelect(b)}>
              <Icon name={b.icon} size={15} />{b.name}<Icon name="ChevronRight" size={13} />
            </button>
          ))}
        </div>
      )}
      <button className="park-full" title={full ? '退出全屏' : '地图全屏'} aria-label={full ? '退出全屏' : '地图全屏'} onClick={() => setFull(!full)}>
        <Icon name={full ? 'Minimize' : 'Maximize'} size={19} />
      </button>
      <div className="map-layers">
        {layers.map(([id, label, icon]) => (
          <button key={id} className={layer === id ? 'on' : ''} aria-pressed={layer === id}
            onClick={() => {
              if (now.z <= 1) setMoved(null) // 没放大就按新图层的位置看，放大了不动
              onLayer(id)
            }}>
            <Icon name={icon} size={16} />{label}
          </button>
        ))}
      </div>
      <div className="map-ctl">
        {[
          ['放大', 'Plus', () => zoom(1.28), now.z >= MAX_ZOOM],
          ['缩小', 'Minus', () => zoom(1 / 1.28), now.z <= 1],
          ['复位', 'Crosshair', () => setMoved(null), !moved],
        ].map(([label, icon, act, disabled]) => (
          <button key={label} title={label} aria-label={label} disabled={disabled} onClick={act}><Icon name={icon} size={18} /></button>
        ))}
      </div>
      <button className="park-credit" onClick={() => setPanel(panel === 'info' ? '' : 'info')}>地图信息 <Icon name="Info" size={12} /></button>
      {panel === 'info' && <div className="park-pop park-info">{PHOTO.note}</div>}
      {children}
    </div>
  )
}
