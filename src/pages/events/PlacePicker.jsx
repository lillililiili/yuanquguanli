import { useEffect, useRef, useState } from 'react'
import { ErrorBox, Field } from '../../components/base'
import { getBuilding, getFloor, listBuildings } from '../../api/event'

export const NO_PLACE = { buildingId: '', floorId: '', roomId: '', deviceId: '', outdoorPlace: '' }
/** 不在楼里的地方 */
const OUTDOOR = ['停车场', '主入口', '光伏车棚', '园区道路', '围墙', '其他室外']
const OUT = 'out:'

/** 楼栋、楼层、房间、设备四级联选。value 至少含这 4 个编号，onChange 收到改动的部分。outdoor 为真时还能选室外，存在 outdoorPlace */
export default function PlacePicker({ value, onChange, fields = {}, required = [], outdoor }) {
  const [options, setOptions] = useState({ buildings: null, floors: [], rooms: [], devices: [] })
  const [loadError, setLoadError] = useState(null)
  const turn = useRef(0)

  // 换楼栋、楼层后，慢的旧结果不要盖掉新的
  const fetchInto = async (request, pick) => {
    const mine = ++turn.current
    setLoadError(null)
    try {
      const d = await request()
      if (mine === turn.current) setOptions((o) => ({ ...o, ...pick(d) }))
    } catch (retryable) {
      if (mine === turn.current) setLoadError({ message: retryable.message, retry: () => fetchInto(request, pick) })
    }
  }
  useEffect(() => {
    fetchInto(listBuildings, (buildings) => ({ buildings }))
    return () => { turn.current++ }
  }, [])

  const pickBuilding = (e) => {
    const outside = e.target.value.startsWith(OUT)
    const buildingId = outside ? '' : e.target.value
    onChange({ ...NO_PLACE, buildingId, outdoorPlace: outside ? e.target.value.slice(OUT.length) : '' })
    setOptions((o) => ({ ...o, floors: [], rooms: [], devices: [] }))
    if (buildingId) fetchInto(() => getBuilding(buildingId), (d) => ({ floors: d.floors }))
  }
  const pickFloor = (e) => {
    const floorId = e.target.value
    onChange({ floorId, roomId: '', deviceId: '' })
    setOptions((o) => ({ ...o, rooms: [], devices: [] }))
    if (floorId) fetchInto(() => getFloor(floorId), (d) => ({ rooms: d.rooms, devices: d.devices }))
  }
  const devices = options.devices.filter((d) => !value.roomId || d.roomId === value.roomId)
  const common = (name) => ({ value: value[name], error: fields[name], required: required.includes(name) })

  return (
    <>
      <Pick label={outdoor ? '位置' : '楼栋'} {...common('buildingId')} value={value.outdoorPlace ? OUT + value.outdoorPlace : value.buildingId} disabled={!options.buildings} onChange={pickBuilding}
        items={(options.buildings || []).map((b) => [b.id, b.name])} more={outdoor && ['室外', OUTDOOR.map((n) => [OUT + n, n])]} />
      <Pick label="楼层" {...common('floorId')} disabled={!options.floors.length} onChange={pickFloor}
        items={options.floors.map((f) => [f.id, f.name])} />
      <Pick label="房间" {...common('roomId')} disabled={!options.rooms.length}
        onChange={(e) => onChange({ roomId: e.target.value, deviceId: '' })} items={options.rooms.map((r) => [r.id, `${r.code} ${r.name}`])} />
      <Pick label="设备" {...common('deviceId')} disabled={!devices.length} onChange={(e) => onChange({ deviceId: e.target.value })}
        items={devices.map((d) => [d.id, `${d.name}（${d.assetNo}）`])} />
      {loadError && <ErrorBox error={loadError} onRetry={loadError.retry} />}
    </>
  )
}

/** 带“请选择”的下拉框。more 是另起一组的选项：[组名, 选项] */
export function Pick({ label, required, error, items, more, ...select }) {
  return (
    <Field label={label} required={required} error={error}>
      <select className="inp" {...select}>
        <option value="">请选择</option>
        {items.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
        {more && <optgroup label={more[0]}>{more[1].map(([k, name]) => <option key={k} value={k}>{name}</option>)}</optgroup>}
      </select>
    </Field>
  )
}
