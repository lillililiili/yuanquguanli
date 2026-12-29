import { useEffect, useRef, useState } from 'react'
import { ErrorBox, Field, Modal, useSubmit } from '../../components/base'
import { deviceCategories, getBuilding, getFloor, listBuildings, saveDevice } from '../../api/asset'
import { listSubsystems } from '../../api/iot'
import { newKeeper } from '../../api/request'
import { useLoad } from '../power/useLoad'
import { Pick } from '../events/PlacePicker'
import { Buttons } from './parts'

const TEXT = ['assetNo', 'pointCode', 'name', 'category', 'subsystemCode', 'model', 'manufacturer', 'serialNo', 'commissionedOn', 'buildingId', 'floorId', 'roomId']

/** 新增或修改设备 */
export default function EditDevice({ device, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    ...Object.fromEntries(TEXT.map((k) => [k, device?.[k] ?? ''])),
    isKey: !!device?.isKey, controllable: !!device?.controllable,
    params: Object.entries(device?.ratedParams || {}).map(([name, value]) => ({ name, value: String(value) })),
  }))
  const options = useLoad(() => Promise.all([deviceCategories(), listSubsystems(), listBuildings()]).then(([categories, subsystems, buildings]) => ({ categories, subsystems, buildings })))
  const floors = useLoad(() => (form.buildingId ? getBuilding(form.buildingId).then((b) => b.floors) : Promise.resolve([])), [form.buildingId])
  const rooms = useLoad(() => (form.floorId ? getFloor(form.floorId).then((f) => f.rooms) : Promise.resolve([])), [form.floorId])
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const { params, ...rest } = form
    const body = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === '' ? null : v]))
    body.ratedParams = Object.fromEntries(params.filter((p) => p.name.trim()).map((p) => [p.name.trim(), p.value.trim()]))
    onSaved(await saveDevice(device?.id, body, keyFor(body)))
  })
  const set = (next) => setForm((f) => ({ ...f, ...next }))
  const edit = (k) => (e) => set({ [k]: e.target.value })
  const input = (k, label, more = {}) => (
    <Field label={label} required={more.required} error={fields[k]}>
      <input className="inp" name={k} maxLength={80} value={form[k]} onChange={edit(k)} {...more} required={undefined} />
    </Field>
  )
  const param = (i, next) => set({ params: form.params.map((p, j) => (j === i ? { ...p, ...next } : p)) })
  const o = options.data || { categories: [], subsystems: [], buildings: [] }
  const loadError = options.error || floors.error || rooms.error
  useEffect(() => {
    // 供配电设备只看不控
    if (form.subsystemCode === 'POWER' && form.category !== 'PCS' && form.controllable) set({ controllable: false })
  }, [form.subsystemCode, form.category, form.controllable])
  return (
    <Modal title={device ? '修改设备' : '新增设备'} icon="Box" width={760} onClose={busy ? undefined : onClose}>
      {loadError ? <ErrorBox error={loadError} onRetry={() => [options, floors, rooms].forEach((x) => x.error && x.reload())} /> : (
        <form onSubmit={submit}>
          <div className="dv-form">
            {input('assetNo', '资产编号', { required: true, maxLength: 40, autoFocus: !device })}
            {input('name', '名称', { required: true })}
            {input('pointCode', '点位编号', { maxLength: 40 })}
            <Pick label="类型" required error={fields.category} value={options.data ? form.category : ''} onChange={edit('category')}
              items={o.categories.map((c) => [c.category, c.categoryText])} />
            <Pick label="子系统" required error={fields.subsystemCode} value={options.data ? form.subsystemCode : ''} onChange={edit('subsystemCode')}
              items={o.subsystems.map((s) => [s.code, s.name])} />
            {input('commissionedOn', '投运日期', { type: 'date' })}
            <Pick label="楼栋" error={fields.buildingId} value={options.data ? form.buildingId : ''}
              onChange={(e) => set({ buildingId: e.target.value, floorId: '', roomId: '' })} items={o.buildings.map((b) => [b.id, b.name])} />
            <Pick label="楼层" disabled={!floors.data?.length} value={floors.data ? form.floorId : ''}
              onChange={(e) => set({ floorId: e.target.value, roomId: '' })} items={(floors.data || []).map((f) => [f.id, f.name])} />
            <Pick label="房间" disabled={!rooms.data?.length} value={rooms.data ? form.roomId : ''} onChange={edit('roomId')}
              items={(rooms.data || []).map((r) => [r.id, `${r.code} ${r.name}`])} />
            {input('model', '型号')}
            {input('manufacturer', '厂家')}
            {input('serialNo', '出厂编号')}
          </div>
          <div className="row" style={{ gap: 24, margin: '4px 0 12px' }}>
            <label className="row"><input type="checkbox" checked={form.isKey} onChange={(e) => set({ isKey: e.target.checked })} />重点设备</label>
            <label className="row">
              <input type="checkbox" checked={form.controllable} disabled={form.subsystemCode === 'POWER' && form.category !== 'PCS'}
                onChange={(e) => set({ controllable: e.target.checked })} />可远程控制
            </label>
            {fields.controllable && <span className="form-error" role="alert">{fields.controllable}</span>}
          </div>
          <div className="sec-t">铭牌参数</div>
          {form.params.map((p, i) => (
            <div key={i} className="row" style={{ marginBottom: 8 }}>
              <input className="inp" aria-label={`第 ${i + 1} 项名称`} placeholder="名称，如 额定容量" maxLength={30} value={p.name} onChange={(e) => param(i, { name: e.target.value })} />
              <input className="inp" aria-label={`第 ${i + 1} 项数值`} placeholder="数值和单位，如 1250 kVA" maxLength={80} value={p.value} onChange={(e) => param(i, { value: e.target.value })} />
              <button type="button" className="link-btn danger" style={{ whiteSpace: 'nowrap' }} onClick={() => set({ params: form.params.filter((_, j) => j !== i) })}>删除</button>
            </div>
          ))}
          <button type="button" className="btn sm" disabled={form.params.length >= 30} onClick={() => set({ params: [...form.params, { name: '', value: '' }] })}>加一项</button>
          {fields.ratedParams && <div className="form-error" role="alert">{fields.ratedParams}</div>}
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <Buttons busy={busy} text="保存" onClose={onClose} />
        </form>
      )}
    </Modal>
  )
}
