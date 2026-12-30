import { useMemo, useState } from 'react'
import { accessSummary } from '../api/access'
import { energyByBuilding } from '../api/energy'
import { overviewMap } from '../api/overview'
import { powerSummary } from '../api/power'
import { go } from '../bus'
import { num } from '../format'
import { can, useSession } from '../session'
import { ErrorBox } from './base'
import { buildingIcon } from './buildingIcon'
import { useLive } from './live'
import ParkMap from './ParkMap'
import { PHOTO } from './parkImage'

const LAYERS = [['all', '综合', 'Layers'], ['energy', '能耗', 'Zap'], ['security', '安防', 'ShieldCheck'], ['fire', '消防', 'Flame'], ['traffic', '通行', 'Car']]
const LEGEND = { energy: '今日用电量', security: '摄像机在线 / 总数', fire: '消防设备在线 / 总数', traffic: '门禁在线 / 总数，今日进出次数' }
/** 这个图层看哪类事件、数哪种设备 */
const ABOUT = { energy: ['ENERGY'], security: ['SECURITY', 'camera'], fire: ['FIRE', 'fire'], traffic: ['ACCESS', 'door'] }
const TONE = { URGENT: 'hot', IMPORTANT: 'mid' }

/** 没登记成楼栋的地方，x、y 是照片上的像素 */
const PLACES = {
  pv: { id: 'PV', x: 209, y: 1154, label: '光伏车棚', icon: 'Sun' },
  parking: { id: 'PK', x: 1408, y: 926, label: '停车场', icon: 'SquareParking' },
  gate: { id: 'GATE', x: 1260, y: 1568, label: '主入口', icon: 'DoorOpen' },
  garage: { id: 'CAR', x: 883, y: 1493, label: '车库出入口', icon: 'CarFront' },
}

const online = (c) => (c.onlineCount == null ? '未接入' : `${c.onlineCount}/${c.total}`)
const passed = (inCount, outCount) => (inCount == null && outCount == null ? '暂无数据' : `进 ${num(inCount)} · 出 ${num(outCount)}`)

/**
 * 园区图加上各图层的数。综合态势和数字孪生共用。
 * <CampusMap onSelect={(楼栋) => ...} />，不给 onSelect 楼栋就不能点
 */
export default function CampusMap({ onSelect, twin }) {
  const { permissions } = useSession()
  const [layer, setLayer] = useState('all')
  const map = useLive(overviewMap, { topics: 'event' })
  const more = useLive(() => loadMore(layer, permissions), { deps: [layer] })
  const buildings = map.data?.buildings
  const points = useMemo(() => (buildings ? pointsOf(layer, buildings, more.data || {}, permissions, onSelect) : []),
    [layer, buildings, more.data, permissions, onSelect])
  return (
    <ParkMap name={map.data?.parkName || '园区'} twin={twin} layers={LAYERS} layer={layer} onLayer={setLayer} y={layer === 'traffic' ? 1212 : 1140}
      points={points} legend={more.error ? more.error.message : LEGEND[layer]}
      buildings={(buildings || []).map((b) => ({ ...b, icon: buildingIcon(b) }))} onSelect={onSelect}>
      {map.error && <div className="card park-fail"><ErrorBox error={map.error} onRetry={map.reload} /></div>}
    </ParkMap>
  )
}

/** 能耗、通行图层另外要的数。没权限的不取，标签上就不写 */
async function loadMore(layer, permissions) {
  const get = (need, load) => (can(permissions, need) ? load() : null)
  if (layer === 'energy') {
    const [byBuilding, power] = await Promise.all([
      get(['energy:view', 'twin:view', 'home:view'], energyByBuilding),
      get(['power:view', 'energy:view', 'home:view'], powerSummary),
    ])
    return { used: byBuilding && new Map(byBuilding.items.map((i) => [i.buildingId, i])), power }
  }
  if (layer === 'traffic') return { access: await get(['access:view', 'home:view'], accessSummary) }
  return {}
}

function pointsOf(layer, buildings, { used, power, access }, permissions, onSelect) {
  const [category, kind] = ABOUT[layer] || []
  const link = (...pages) => {
    const page = pages.find((p) => can(permissions, p + ':view'))
    return page && (() => go('#/' + page))
  }
  const points = buildings.filter((b) => b.mapX != null && b.mapY != null && (!kind || b[kind])).map((b) => {
    const events = category ? b.byCategory.find((c) => c.category === category) : { count: b.openEventCount, topLevel: b.topLevel, topLevelText: b.topLevelText }
    const tone = TONE[events?.topLevel]
    const own = {
      all: { icon: buildingIcon(b) },
      energy: { icon: 'Zap', detail: used && (used.get(b.id)?.metered ? num(used.get(b.id).energyKwh) + ' kWh' : '未装表') },
      security: { icon: 'Video', tone: 'camera' },
      fire: { icon: 'Flame' },
      traffic: { icon: 'DoorOpen' },
    }[layer]
    return {
      id: b.code, x: (b.mapX / 100) * PHOTO.width, y: (b.mapY / 100) * PHOTO.height, label: b.name,
      ...own,
      ...(kind && { detail: online(b[kind]) }),
      ...(kind && b[kind].onlineCount == null && { tone: 'off' }),
      ...(tone && { tone, icon: 'TriangleAlert' }),
      hint: events?.count ? `${events.count} 件事件没归档，最急的是${events.topLevelText}` : undefined,
      onClick: onSelect && (() => onSelect(b)),
    }
  })
  if (layer === 'all') points.push({ ...PLACES.pv, onClick: link('power', 'energy') }, { ...PLACES.parking, onClick: link('access') }, { ...PLACES.gate, onClick: link('access') })
  if (layer === 'energy') points.push({ ...PLACES.pv, detail: power && `发电 ${num(power.pvKw, 1)} kW`, onClick: link('power', 'energy') })
  if (layer === 'traffic') {
    points.push(
      { ...PLACES.gate, detail: access && passed(access.peopleInCount, access.peopleOutCount), onClick: link('access') },
      { ...PLACES.garage, detail: access && passed(access.carInCount, access.carOutCount), onClick: link('access') },
      { ...PLACES.parking, detail: access && `空闲充电位 ${num(access.chargerFree)}`, onClick: link('access') },
    )
  }
  return points
}
