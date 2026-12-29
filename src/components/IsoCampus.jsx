import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BUILDINGS, CAMERAS, PARK_NAME } from '../data/park'
import { activeEvents, useStore, useTick, bld, kpis, go } from '../store'
import { parkCredits, ParkPlayer } from './CameraView'
import Icon from './Icon'
import { Modal } from './common'
import parkAerial from '../assets/aerial.jpg'
import { PV_KWH } from '../data/energy'
import BuildingFocus, { buildingFrame, campusView } from './BuildingFocus'

/* The image is 2361 × 1815. Anchor points are expressed in its original coordinate system. */
export const parkSpots = {
  B1: [1278, 1126, '综合办公楼', 'Building2'],
  B2: [440, 1028, '研发中心', 'Building2'],
  B3: [1030, 841, '实验楼', 'FlaskConical'],
  B4: [632, 1251, '培训中心', 'Building'],
  B5: [331, 1363, '职工食堂', 'Utensils'],
  P1: [697, 980, '配电房', 'Zap'],
  E1: [1049, 1154, '储能站', 'BatteryCharging'],
  PV: [209, 1154, '光伏车棚', 'Sun'],
  PK: [1408, 926, '停车场', 'SquareParking'],
  GATE: [1260, 1568, '主入口', 'DoorOpen'],
  FENCE: [439, 890, '北侧周界', 'Fence'],
  CAR: [883, 1493, '车库出入口', 'CarFront'],
}
const parkLayers = [
  ['all', '综合', 'Layers'],
  ['energy', '能耗', 'Zap'],
  ['security', '安防', 'ShieldCheck'],
  ['fire', '消防', 'Flame'],
  ['traffic', '通行', 'Car'],
]
const spotScenes = {
  PK: 'lane',
  GATE: 'gate',
  P1: 'room',
  FENCE: 'fence',
  B3: 'corridor',
  B1: 'lobby',
  B5: 'kitchen',
  CAR: 'carGate',
  B2: 'door',
}
const cameraAt = (id) => CAMERAS.find((camera) => camera.scene === spotScenes[id])
const parkList = {
  all: ['B1', 'B2', 'B4', 'B5', 'P1', 'E1', 'PV', 'PK'],
  twin: ['B1', 'B2', 'B3', 'B4', 'B5', 'P1', 'E1', 'PV', 'PK', 'GATE'],
  energy: ['B1', 'B2', 'B3', 'B4', 'B5', 'P1', 'E1', 'PV'],
  security: ['B1', 'B2', 'B3', 'B5', 'P1', 'PK', 'GATE', 'FENCE', 'CAR'],
  fire: ['B1', 'B2', 'B3', 'B4', 'B5', 'P1', 'PK'],
  traffic: ['GATE', 'PK', 'CAR', 'B1', 'B2'],
}
const parkClamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

function parkFrame(w, h, view) {
  const k = Math.max(w / campusView.width, h / campusView.height) * view.z || 1
  const left = parkClamp(w / 2 - view.x * k, w - campusView.width * k, 0)
  const top = parkClamp(h / 2 - view.y * k, h - campusView.sourceHeight * k, -campusView.top * k)
  return { k, left, top, cx: (w / 2 - left) / k, cy: (h / 2 - top) / k }
}
export default function IsoCampus({ twin = false, layer, setLayer, onSelect }) {
  const state = useStore(),
    now = useTick(3000)
  const alerts = activeEvents(state).filter((e) => e.step < 4),
    stats = kpis(state, now)
  const [archive, setArchive] = useState(false)
  const ref = useRef(null),
    drag = useRef(null)
  const start = { x: 810, y: 1186, z: 1 }
  const [view, move] = useState(start),
    [size, resize] = useState([0, 0]),
    [panel, open] = useState(''),
    [plain, hide] = useState(false)
  const [expanded, expand] = useState(false),
    [cam, play] = useState(null)
  const [w, h] = size,
    { k, left, top, cx, cy } = parkFrame(w, h, view.z === 1 ? {
      ...view,
      y: layer === 'energy' || layer === 'fire' ? 1138 : ['security', 'traffic'].includes(layer) ? 1212 : 1186,
    } : view)
  const visible = parkList[layer === 'all' && twin ? 'twin' : layer]
  useLayoutEffect(() => {
    const el = ref.current
    const update = () => resize([el.clientWidth, el.clientHeight])
    const ro = new ResizeObserver(update)
    ro.observe(el)
    update()
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const down = (e) => {
      if (!e.target.closest('.park-pop,.park-select,.park-credit')) open('')
    }
    const esc = (e) => {
      if (e.key === 'Escape') {
        if (archive) setArchive(false)
        else if (cam) play(null)
        else if (panel) open('')
        else expand(false)
      }
    }
    window.addEventListener('keydown', esc)
    document.addEventListener('pointerdown', down)
    return () => {
      window.removeEventListener('keydown', esc)
      document.removeEventListener('pointerdown', down)
    }
  }, [archive, cam, panel])
  useEffect(() => {
    if (!expanded) return
    const el = ref.current.closest('.main')
    if (!el) return
    const saved = el.style.overflow
    el.style.overflow = 'hidden'
    return () => {
      el.style.overflow = saved
    }
  }, [expanded])
  const reset = () => {
    move(start)
    hide(false)
    open('')
  }
  const zoom = (factor, dx = 0, dy = 0) => {
    const z = parkClamp(view.z * factor, 1, 3.5)
    if (z <= 1) return move(start)
    move({ z, x: cx + (dx / k) * (1 - view.z / z), y: cy + (dy / k) * (1 - view.z / z) })
  }
  const handleDown = (e) => {
    if (e.button !== 0 || view.z <= 1) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, cx, cy }
  }
  const handleMove = (e) => {
    const d = drag.current
    if (d && e.currentTarget.hasPointerCapture(e.pointerId))
      move({ x: d.cx - (e.clientX - d.x) / k, y: d.cy - (e.clientY - d.y) / k, z: view.z })
  }
  // Use the pointer as the zoom anchor, with ordinary page scrolling at the zoom limits.
  useEffect(() => {
    const surface = ref.current.querySelector('.park-pan')
    const wheel = (event) => {
      if (event.ctrlKey || event.metaKey) return
      if ((view.z === 1 && event.deltaY > 0) || (view.z >= 3.5 && event.deltaY < 0)) return
      event.preventDefault()
      const r = surface.getBoundingClientRect()
      zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX - r.left - w / 2, event.clientY - r.top - h / 2)
    }
    surface.addEventListener('wheel', wheel, { passive: false })
    return () => surface.removeEventListener('wheel', wheel)
  }, [w, h, view])
  const enter = (id) => {
    open('')
    if (id === 'PV') return go('#/energy')
    if ((layer === 'security' || layer === 'traffic') && cameraAt(id)) return play(cameraAt(id))
    if (layer === 'fire' && id !== 'PK') {
      const alarm = alerts.find((e) => e.loc?.b === id && (e.cat === '消防' || e.level === '紧急'))
      return alarm ? go('#/events/' + alarm.id) : go('#/twin/' + id + '/1')
    }
    if (id === 'PK' || id === 'GATE') {
      const alarm = id === 'PK' && alerts.find((e) => e.loc?.b === 'PK')
      return alarm ? go('#/events/' + alarm.id) : go('#/access')
    }
    onSelect(id)
  }
  const point = (id) => {
    const [px, py, title, icon] = parkSpots[id],
      x = left + px * k,
      y = top + py * k
    const active = alerts.find(
      (e) => e.loc?.zoneTag === id && (e.level === '紧急' || (layer === 'fire' && e.cat === '消防')),
    )
    let label = title,
      glyph = active ? 'TriangleAlert' : icon,
      detail = '',
      action = '进入' + title
    if (layer === 'energy') {
      glyph = 'Zap'
      detail = id === 'PV' ? PV_KWH.toLocaleString() + ' kWh' : bld(id, state, now).kw + ' kW'
    }
    if (layer === 'security' || layer === 'traffic') {
      glyph = layer === 'security' ? 'Video' : icon
      action = '查看' + cameraAt(id).name + '影像'
      if (id === 'B1') label = '办公楼大厅'
      if (id === 'B2') label = '研发中心东门'
      if (layer === 'traffic' && id === 'PK') detail = '余 ' + stats.free + ' 位'
    }
    if (layer === 'fire') {
      glyph = 'Flame'
      action = '查看' + title + '消防点位'
    }
    if (id === 'PV') action = '查看光伏发电情况'
    if (layer === 'all' && id === 'PK')
      action = '查看停车场' + (alerts.some((e) => e.loc?.b === 'PK') ? '告警' : '通行')
    const isHot = active && ['all', 'fire', 'energy'].includes(layer)
    const color = isHot
      ? 'hot'
      : layer === 'security'
        ? 'camera'
        : layer === 'energy'
          ? id === 'B1'
            ? 'high'
            : id === 'B2'
              ? 'mid'
              : ''
          : ''
    if (x < 0 || x > w || y < 0 || y > h) return null
    const font = Math.max(13, Math.min(window.innerWidth * .0104, 22))
    const half = detail && layer !== 'energy' ? font * 5.7 : (label.length * .54 + 1.85) * font
    const shift = parkClamp(x, half + 8, w - half - 8) - x
    return (
      <button
        key={id}
        aria-label={action}
        data-spot={id}
        title={action + (isHot ? ' · ' + active.title : '')}
        className={
          'park-point ' +
          color +
          (y < (layer === 'energy' ? 90 : 70) ||
          (id === 'B2' && layer === 'security' && y < h - 72) ||
          (id === 'PK' && layer === 'traffic' && y < Math.max(120, w * .12)) ||
          (['B2', 'P1', 'FENCE'].includes(id) && y < Math.max(116, w * .11))
            ? ' below'
            : '')
        }
        onClick={() => enter(id)}
        style={{ left: x, top: y, '--shift': shift + 'px' }}
      >
        <span className="park-title">
          <Icon name={glyph} size={15} strokeWidth={1.9} />
          {label}
          {detail && <b>{detail}</b>}
        </span>
        <i className="park-stem" />
        <i className="park-dot" />
      </button>
    )
  }
  const legend = {
    all: '',
    energy: '楼栋负荷与光伏发电',
    security: '监控点位 · 查看影像',
    fire: '消防监测 · 2,416 个探测点',
    traffic: '在场车辆 ' + stats.cars + ' 辆',
  }
  return (
    <div
      ref={ref}
      aria-label="园区实景地图"
      className={'park-map layer-' + layer + (expanded ? ' park-expanded' : '') + (twin ? ' park-twin' : '')}
    >
      <div
        className="park-pan"
        style={{ cursor: view.z > 1 ? 'grab' : 'zoom-in' }}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onLostPointerCapture={() => (drag.current = null)}
        onDoubleClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect()
          view.z > 2.8 ? reset() : zoom(1.5, e.clientX - b.left - w / 2, e.clientY - b.top - h / 2)
        }}
      >
        <img
          alt="国电南瑞园区航拍实景"
          className="park-img"
          draggable={false}
          src={parkAerial}
          style={{ width: 2361 * k, height: 1815 * k, left, top }}
        />
        <span
          className="park-sign"
          aria-hidden="true"
          style={{ width: 84 * k, height: 26 * k, left: left + 1055 * k, top: top + 1342 * k }}
        />
        <div className="park-atmosphere" />
      </div>
      {!plain && w > 0 && visible.map(point)}
      <button
        className="park-select"
        onClick={() => open(panel === 'menu' ? '' : 'menu')}
        aria-expanded={panel === 'menu'}
      >
        <Icon name="MapPin" size={18} color="#008c7c" />
        {PARK_NAME}
        <Icon name={panel === 'menu' ? 'ChevronUp' : 'ChevronDown'} size={14} />
      </button>
      {panel === 'menu' && (
        <div className="park-pop park-menu">
          <button
            onClick={() => {
              open('')
              setArchive(true)
            }}
          >
            <Icon name="FileText" />
            查看园区档案
          </button>
          <button
            onClick={() => {
              hide(!plain)
              open('')
            }}
          >
            <Icon name={plain ? 'Eye' : 'EyeOff'} />
            {plain ? '显示点位' : '隐藏点位'}
          </button>
          <button
            onClick={() => {
              reset()
              expand(false)
              setLayer('all')
              go(twin ? '#/home' : '#/twin')
            }}
          >
            <Icon name={twin ? 'LayoutDashboard' : 'Box'} />
            {twin ? '综合态势' : '数字孪生'}
          </button>
          <div className="park-divider" />
          {BUILDINGS.map((b) => (
            <button
              key={b.id}
              onClick={() => {
                open('')
                onSelect(b.id)
              }}
            >
              <Icon name={parkSpots[b.id][3]} size={15} />
              {b.name}
              <Icon name="ChevronRight" size={13} />
            </button>
          ))}
          <button disabled title="二期园区规划中">
            <Icon name="MapPin" />
            二期园区 · 规划中
          </button>
        </div>
      )}
      <button
        className="park-full"
        title={expanded ? '退出全屏' : '地图全屏'}
        aria-label={expanded ? '退出全屏' : '地图全屏'}
        onClick={() => expand(!expanded)}
      >
        <Icon name={expanded ? 'Minimize' : 'Maximize'} size={19} />
      </button>
      <div className="map-layers">
        {parkLayers.map(([id, label, icon]) => (
          <button
            key={id}
            className={layer === id ? 'on' : ''}
            aria-pressed={layer === id}
            onClick={() => {
              reset()
              setLayer(id)
            }}
          >
            <Icon name={icon} size={16} />
            {label}
          </button>
        ))}
      </div>
      {legend[layer] && !plain && <span className="park-key">{legend[layer]}</span>}
      <div className="map-ctl">
        {[
          ['放大', 'Plus', () => zoom(1.28), view.z >= 3.5],
          ['缩小', 'Minus', () => zoom(1 / 1.28), view.z <= 1],
          ['复位', 'Crosshair', reset, false],
        ].map(([label, icon, fn, disabled]) => (
          <button key={label} onClick={fn} title={label} aria-label={label} disabled={disabled}>
            <Icon name={icon} size={18} />
          </button>
        ))}
      </div>
      <button className="park-credit" title="查看地图与影像来源" onClick={() => open(panel === 'info' ? '' : 'info')}>
        地图信息 <Icon name="Info" size={12} />
      </button>
      {panel === 'info' && (
        <div className="park-pop park-info">
          <strong>地图与影像来源</strong>
          <p>
            航拍来自
            <a
              href="https://pdf.dfcfw.com/pdf/H2_AN202604291821752995_1.pdf?t=1779030215480#page=54"
              target="_blank"
              rel="noopener noreferrer"
            >
              国电南瑞 2025 年 ESG 报告
            </a>
            第 104–105 页。楼栋用途和点位按平台档案标注，未经现场测绘核验。
          </p>
          <p>上海、深圳固定机位录像经裁剪、静音并叠加人车检测框。变电站实拍照片另行标注设备。参考影像与业务记录中的人员、车辆无关。</p>
          <div className="source-links">
            {Object.entries(parkCredits).map(([id, [name, author, url]]) => (
              <a key={id} title={author} href={url} target="_blank" rel="noopener noreferrer">
                {name}
              </a>
            ))}
          </div>
          <a href="https://www.pexels.com/license/" target="_blank" rel="noopener noreferrer">
            Pexels 影像许可
          </a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">巡检照片 CC BY 4.0</a>
        </div>
      )}
      {archive &&
        createPortal(
          <Modal
            title={`园区档案 · ${PARK_NAME}`}
            icon="Building2"
            width={620}
            onClose={() => setArchive(false)}
            foot={
              <>
                <button className="btn" onClick={() => setArchive(false)}>
                  关闭
                </button>
                <button
                  className="btn pri"
                  onClick={() => {
                    setArchive(false)
                    expand(false)
                    go('#/twin')
                  }}
                >
                  进入数字孪生
                </button>
              </>
            }
          >
            <div className="kv" style={{ fontSize: 13.5, gap: '10px 16px' }}>
              <span>管理单位</span>
              <span>园区运营管理中心</span>
              <span>占地 / 建筑面积</span>
              <span>5.4 万㎡ / {BUILDINGS.reduce((sum, b) => sum + b.area, 0).toLocaleString()} ㎡</span>
              <span>建筑</span>
              <span>综合办公楼、研发中心、实验楼、培训中心、职工食堂、1 号配电房、储能站</span>
              <span>能源设施</span>
              <span>10kV 双回进线 · 2×1250kVA 变压器 · 分布式光伏 320kWp · 储能 2MWh · 充电桩 32 个</span>
              <span>感知设备</span>
              <span>设备台账 {stats.devices.toLocaleString()} 台 · 视频 186 路 · 消防探测点 2,416 个</span>
              <span>集成子系统</span>
              <span>楼宇自控、安防、消防、停车、能耗、电力监控、门禁道闸（7 个）</span>
              <span>常驻人员</span>
              <span>
                {BUILDINGS.reduce((sum, b) => sum + b.people, 0).toLocaleString()} 人 · 今日访客 {stats.visitors} 人
              </span>
            </div>
          </Modal>,
          document.body,
        )}
      {cam && <ParkPlayer cam={cam} close={() => play(null)} />}
    </div>
  )
}
export function ParkBuilding({ b, alarms, children }) {
  const [diagram, setDiagram] = useState(false)
  const levels = Array.from({ length: b.floors }, (_, j) => b.floors - j)
  const [frame, measure] = useState([0, 0]),
    box = useRef(null)
  useLayoutEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => measure([entry.contentRect.width, entry.contentRect.height]))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [diagram])
  const focus = buildingFrame(b.id, ...frame)
  const { tx, ty, scale, hasRightMenu } = focus
  return (
    <section className="card park-building">
      <div className="card-h">
        <h3>{b.name}</h3>
        <span className="sub">选择楼层查看设备</span>
        <div className="seg">
          <button className={!diagram ? 'on' : ''} onClick={() => setDiagram(false)}>
            园区实景
          </button>
          <button className={diagram ? 'on' : ''} onClick={() => setDiagram(true)}>
            楼层透视
          </button>
        </div>
      </div>
      {diagram ? (
        children
      ) : (
        <div className="park-facade" ref={box}>
          <img
            src={parkAerial}
            alt={b.name + '在园区航拍图中的位置'}
            className="park-img"
            draggable={false}
            style={{ width: 2361 * scale, height: 1815 * scale, left: tx, top: ty }}
          />
          <span
            className="park-sign"
            aria-hidden="true"
            style={{ width: 84 * scale, height: 26 * scale, left: tx + 1055 * scale, top: ty + 1342 * scale }}
          />
          <BuildingFocus building={b} frame={focus} icon={parkSpots[b.id][3]} />
          <div className={'park-levels' + (hasRightMenu ? ' on-right' : '')}>
            {levels.map((f) => {
              const alarm = alarms.find((e) => e.loc?.f === f),
                label = b.floors === 1 ? '室内' : f + 'F'
              return (
                <button
                  className={alarm ? 'flagged' : ''}
                  key={f}
                  title={alarm?.title || '查看' + label}
                  onClick={() => go('#/twin/' + b.id + '/' + f)}
                >
                  <b>{label}</b>
                  <span>
                    {alarm ? (
                      <>
                        <Icon name="TriangleAlert" size={14} />
                        {alarm.title}
                      </>
                    ) : (
                      '查看平面'
                    )}
                  </span>
                  <Icon name="ChevronRight" size={15} />
                </button>
              )
            })}
          </div>
          <span className="park-caption">{b.name} · 楼栋定位</span>
        </div>
      )}
    </section>
  )
}
