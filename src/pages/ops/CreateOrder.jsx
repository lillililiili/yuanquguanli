import { useRef, useState } from 'react'
import { Field, Modal, useSubmit } from '../../components/base'
import { createOrder } from '../../api/work'
import { newKeeper } from '../../api/request'
import './ops.css'
import PlacePicker, { NO_PLACE, Pick } from '../events/PlacePicker'
import { Buttons, people, TYPES } from './parts'

/** 新建工单。事件工单从事件里派，这里不能选。传了 device（id、name、assetNo）就用这台设备，不再选位置 */
export default function CreateOrder({ team, device, onClose, onSaved }) {
  const [form, setForm] = useState({ type: '', title: '', content: '', assigneeId: '', ...NO_PLACE, deviceId: device?.id || '' })
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const { type, title, content, deviceId, assigneeId } = form
    const body = { type: type || null, title, content, deviceId: deviceId || null, assigneeId: assigneeId || null }
    onSaved(await createOrder(body, keyFor(body)))
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <Modal title="新建工单" icon="ClipboardPlus" width={560} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="名称" required error={fields.title}>
          <input className="inp" autoFocus maxLength={120} value={form.title} onChange={edit('title')} />
        </Field>
        {device && <div className="wo-device"><span>设备</span><b>{device.name}</b><span className="num">{device.assetNo}</span></div>}
        <div className="wo-two">
          <Pick label="类型" required error={fields.type} value={form.type} onChange={edit('type')} items={TYPES.filter(([c]) => c !== 'EVENT')} />
          <Pick label="负责人" required error={fields.assigneeId} value={form.assigneeId} onChange={edit('assigneeId')} items={people(team)} />
          {!device && <PlacePicker value={form} onChange={(p) => setForm({ ...form, ...p })} fields={fields} />}
        </div>
        <Field label="要做什么" error={fields.content}>
          <textarea className="inp" rows={3} maxLength={1000} value={form.content} onChange={edit('content')} />
        </Field>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Buttons busy={busy} text="派单" onClose={onClose} />
      </form>
    </Modal>
  )
}
