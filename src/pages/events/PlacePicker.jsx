import { useEffect, useRef, useState } from 'react'
import { ErrorBox, Field } from '../../components/base'
import { getBuilding, getFloor, listBuildings } from '../../api/event'

export const NO_PLACE = { buildingId: '', floorId: '', roomId: '', deviceId: '' }

/** 楼栋、楼层、房间、设备四级联选。value 至少含这 4 个编号，onChange 收到改动的部分 */
export default function PlacePicker({ value, onChange, fields = {}, required = [] }) {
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
    const buildingId = e.target.value
    onChange({ ...NO_PLACE, buildingId })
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
      <Pick label="楼栋" {...common('buildingId')} disabled={!options.buildings} onChange={pickBuilding}
        items={(options.buildings || []).map((b) => [b.id, b.name])} />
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

/** 带“请选择”的下拉框 */
export function Pick({ label, required, error, items, ...select }) {
  return (
    <Field label={label} required={required} error={error}>
      <select className="inp" {...select}>
        <option value="">请选择</option>
        {items.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
      </select>
    </Field>
  )
}
