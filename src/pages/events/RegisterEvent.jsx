import { useRef, useState } from 'react'
import { Field, Modal, useSubmit } from '../../components/base'
import { createEvent } from '../../api/event'
import { newKeeper } from '../../api/request'
import PlacePicker, { NO_PLACE, Pick } from './PlacePicker'
import { CATEGORIES } from './parts'

const LEVELS = [['URGENT', '紧急'], ['IMPORTANT', '重要'], ['NORMAL', '一般']]

/** 人工登记事件。onSaved 收到新建的事件 */
export default function RegisterEvent({ onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', category: '', level: '', ...NO_PLACE })
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v || null]))
    onSaved(await createEvent(body, keyFor(body)))
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  return (
    <Modal title="登记事件" icon="BellPlus" width={520} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="事件名称" required error={fields.title}>
          <input className="inp" autoFocus maxLength={120} value={form.title} onChange={edit('title')} />
        </Field>
        <div className="ev-two">
          <Pick label="类别" required error={fields.category} value={form.category} onChange={edit('category')} items={CATEGORIES} />
          <Pick label="等级" required error={fields.level} value={form.level} onChange={edit('level')} items={LEVELS} />
          <PlacePicker value={form} onChange={(p) => setForm({ ...form, ...p })} fields={fields} required={['buildingId']} outdoor />
        </div>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn pri" disabled={busy}>{busy ? '登记中…' : '登记'}</button>
        </div>
      </form>
    </Modal>
  )
}
