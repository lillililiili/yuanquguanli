import { useEffect, useRef, useState } from 'react'
import { ErrorBox, Field, Modal, useSubmit } from '../../components/base'
import { createEvent, getBuilding, getFloor, listBuildings } from '../../api/event'
import { newKeeper } from '../../api/request'
import { CATEGORIES } from './parts'

const LEVELS = [['URGENT', '紧急'], ['IMPORTANT', '重要'], ['NORMAL', '一般']]

/** 人工登记事件。onSaved 收到新建的事件 */
export default function RegisterEvent({ onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', category: '', level: '', buildingId: '', floorId: '', roomId: '', deviceId: '' })
  const [options, setOptions] = useState({ buildings: null, floors: [], rooms: [], devices: [] })
  const [loadError, setLoadError] = useState(null)
  const turn = useRef(0)
  const keyFor = useRef(newKeeper()).current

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

  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v || null]))
    onSaved(await createEvent(body, keyFor(body)))
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const pickBuilding = (e) => {
    const buildingId = e.target.value
    setForm({ ...form, buildingId, floorId: '', roomId: '', deviceId: '' })
    setOptions((o) => ({ ...o, floors: [], rooms: [], devices: [] }))
    if (buildingId) fetchInto(() => getBuilding(buildingId), (d) => ({ floors: d.floors }))
  }
  const pickFloor = (e) => {
    const floorId = e.target.value
    setForm({ ...form, floorId, roomId: '', deviceId: '' })
    setOptions((o) => ({ ...o, rooms: [], devices: [] }))
    if (floorId) fetchInto(() => getFloor(floorId), (d) => ({ rooms: d.rooms, devices: d.devices }))
  }
  const devices = options.devices.filter((d) => !form.roomId || d.roomId === form.roomId)

  return (
    <Modal title="登记事件" icon="BellPlus" width={520} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="事件名称" required error={fields.title}>
          <input className="inp" autoFocus maxLength={120} value={form.title} onChange={edit('title')} />
        </Field>
        <div className="ev-two">
          <Pick label="类别" required error={fields.category} value={form.category} onChange={edit('category')} items={CATEGORIES} />
          <Pick label="等级" required error={fields.level} value={form.level} onChange={edit('level')} items={LEVELS} />
          <Pick label="楼栋" required error={fields.buildingId} disabled={!options.buildings} value={form.buildingId} onChange={pickBuilding}
            items={(options.buildings || []).map((b) => [b.id, b.name])} />
          <Pick label="楼层" error={fields.floorId} disabled={!options.floors.length} value={form.floorId} onChange={pickFloor}
            items={options.floors.map((f) => [f.id, f.name])} />
          <Pick label="房间" error={fields.roomId} disabled={!options.rooms.length} value={form.roomId}
            onChange={(e) => setForm({ ...form, roomId: e.target.value, deviceId: '' })} items={options.rooms.map((r) => [r.id, `${r.code} ${r.name}`])} />
          <Pick label="设备" error={fields.deviceId} disabled={!devices.length} value={form.deviceId} onChange={edit('deviceId')}
            items={devices.map((d) => [d.id, `${d.name}（${d.assetNo}）`])} />
        </div>
        {loadError && <ErrorBox error={loadError} onRetry={loadError.retry} />}
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn pri" disabled={busy}>{busy ? '登记中…' : '登记'}</button>
        </div>
      </form>
    </Modal>
  )
}

function Pick({ label, required, error, items, ...select }) {
  return (
    <Field label={label} required={required} error={error}>
      <select className="inp" {...select}>
        <option value="">请选择</option>
        {items.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
      </select>
    </Field>
  )
}
