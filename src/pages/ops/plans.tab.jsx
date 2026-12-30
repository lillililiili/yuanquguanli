// 保养计划：到期自动生成工单
import { useEffect, useRef, useState } from 'react'
import { deletePlan, listPlans, orderTeam, savePlan } from '../../api/work'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { dateTime } from '../../format'
import { Card, Confirm, DataTable, Field, FilterBar, KeywordBox, Modal, StatusTag, Switch, useList, useSubmit } from '../../components/base'
import { can, useSession } from '../../session'
import PlacePicker, { NO_PLACE, Pick } from '../events/PlacePicker'
import { Buttons, people } from './parts'
import './ops.css'

export const meta = { page: 'ops', tab: 'plans', name: '保养计划', order: 30, need: 'ops:view' }

export default function Plans() {
  const list = useList(listPlans)
  const { permissions } = useSession()
  const editable = can(permissions, 'event:dispatch')
  const [team, setTeam] = useState(null)
  const [dialog, setDialog] = useState(null) // { type: edit / delete, row }
  const close = () => setDialog(null)
  useEffect(() => {
    if (editable) orderTeam().then(setTeam, () => toast('处置人员没取到，请刷新页面', 'alarm'))
  }, [editable])
  const done = (words) => {
    close()
    toast(words, 'success')
    list.reload()
  }
  const columns = [
    { title: '计划', render: (p) => <b>{p.name}</b> },
    { title: '设备', render: (p) => <>{p.deviceName || '—'}{p.assetNo && <small className="wo-sub num">{p.assetNo}</small>}</> },
    { title: '内容', render: (p) => <span className="wo-clip" title={p.content}>{p.content}</span> },
    { title: '周期', width: 80, render: (p) => `${p.cycleDays} 天` },
    { title: '下次日期', width: 110, render: (p) => <span className="num">{p.nextDueOn}</span> },
    { title: '负责人', width: 80, key: 'defaultAssigneeName' },
    { title: '状态', width: 70, render: (p) => <StatusTag code={p.enabled ? 'ENABLED' : 'DISABLED'} text={p.enabled ? '启用' : '停用'} /> },
    ...(editable ? [{
      title: '操作',
      width: 100,
      render: (p) => (
        <>
          <button className="link-btn" onClick={() => setDialog({ type: 'edit', row: p })}>修改</button>
          <button className="link-btn danger" onClick={() => setDialog({ type: 'delete', row: p })}>删除</button>
        </>
      ),
    }] : []),
  ]
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="保养计划" sub="到期当天自动派单" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar right={editable && <button className="btn pri" onClick={() => setDialog({ type: 'edit', row: {} })}>新增计划</button>}>
          <KeywordBox placeholder="计划名称 / 内容" value={list.query.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} empty={list.query.keyword ? '没有找到' : '还没有保养计划'} />
      </Card>
      {dialog?.type === 'edit' && <EditPlan row={dialog.row} team={team} onClose={close} onSaved={(p) => done(p.dispatchedOrderNo ? `已保存，计划到期了，已派出工单 ${p.dispatchedOrderNo}` : '已保存')} />}
      {dialog?.type === 'delete' && (
        <Confirm title={`删除“${dialog.row.name}”`} okText="删除" danger onClose={close}
          onOk={async () => {
            await deletePlan(dialog.row.id)
            done('已删除')
          }}>
          以后不再自动派单，已经派出的工单不受影响。
        </Confirm>
      )}
    </div>
  )
}

function EditPlan({ row, team, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: row.name || '', content: row.content || '', cycleDays: row.cycleDays || 90, defaultAssigneeId: row.defaultAssigneeId || '',
    nextDueOn: row.nextDueOn || dateTime(Date.now() + 86400000).slice(0, 10), enabled: row.enabled ?? true,
  })
  const [place, setPlace] = useState({ ...NO_PLACE, deviceId: row.deviceId || '' })
  const [moving, setMoving] = useState(!row.id)
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = {
      ...form, cycleDays: form.cycleDays || null, nextDueOn: form.nextDueOn || null,
      defaultAssigneeId: form.defaultAssigneeId || null, deviceId: place.deviceId || null,
    }
    onSaved(await savePlan(row.id, body, keyFor(body)))
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const swap = () => {
    setPlace(NO_PLACE)
    setMoving(true)
  }
  return (
    <Modal title={row.id ? '修改计划' : '新增计划'} icon="CalendarCheck" width={560} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="计划名称" required error={fields.name}>
          <input className="inp" autoFocus maxLength={80} value={form.name} onChange={edit('name')} />
        </Field>
        {!moving && (
          <div className="wo-device">
            <span>设备</span><b>{row.deviceName}</b><span className="num">{row.assetNo}</span>
            <button type="button" className="link-btn" onClick={swap}>换设备</button>
          </div>
        )}
        <div className="wo-two">
          {moving && <PlacePicker value={place} onChange={(p) => setPlace({ ...place, ...p })} fields={fields} required={['deviceId']} />}
          <Field label="周期（天）" required error={fields.cycleDays}>
            <input className="inp" type="number" min={1} max={3650} step={1} value={form.cycleDays} onChange={edit('cycleDays')} />
          </Field>
          <Field label="下次日期" required error={fields.nextDueOn}>
            <input className="inp" type="date" value={form.nextDueOn} onChange={edit('nextDueOn')} />
          </Field>
          <Pick label="负责人" required error={fields.defaultAssigneeId} value={form.defaultAssigneeId} onChange={edit('defaultAssigneeId')} items={people(team)} />
          <div className="form-field"><span>启用</span><Switch on={form.enabled} onChange={(enabled) => setForm({ ...form, enabled })} /></div>
        </div>
        <Field label="保养内容" required error={fields.content}>
          <textarea className="inp" rows={3} maxLength={500} value={form.content} onChange={edit('content')} />
        </Field>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Buttons busy={busy} text="保存" onClose={onClose} />
      </form>
    </Modal>
  )
}
