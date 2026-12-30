// 访客预约：台账、新增、审批、通行码、详情、人工补登记
import { useEffect, useRef, useState } from 'react'
import {
  approveBooking, bookingHosts, createBooking, exportBookings, getBooking, listBookings, listGates, listRecords,
  registerPassage, rejectBooking, renewQrCode,
} from '../../api/access'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { Confirm, DataTable, ErrorBox, Field, FilterBar, KeywordBox, Modal, useList, useSubmit } from '../../components/base'
import { dateTime, text } from '../../format'
import { can, useSession } from '../../session'
import { Loaded, Tag, hhmm, plate, range, today, useData } from './shared'

export const STATUSES = [
  ['PENDING', '待审批'], ['APPROVED', '已审批'], ['ARRIVED', '已到访'], ['LEFT', '已离园'], ['REJECTED', '已拒绝'], ['NO_SHOW', '未到访'],
]
const toParams = ({ date, ...q }) => ({ ...q, ...range(date) })
const visitTime = (b) => `${dateTime(b.visitStart).slice(0, 16)} 至 ${hhmm(b.visitEnd)}`

export function BookingsModal({ turn, onPick, onClose }) {
  const { permissions } = useSession()
  const list = useList((q, signal) => listBookings(toParams(q), signal))
  const q = list.query
  const exporting = useSubmit(() => exportBookings(toParams({ ...q, page: '', pageSize: '' })))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  useEffect(() => {
    if (turn) list.reload()
  }, [turn])
  const columns = [
    { title: '预约时间', width: 200, render: visitTime },
    { title: '访客', key: 'visitorName' },
    { title: '手机号', key: 'visitorPhoneMasked', width: 110 },
    { title: '单位', key: 'company' },
    { title: '受访人', key: 'hostName', width: 80 },
    { title: '事由', key: 'reason' },
    { title: '车牌', width: 100, render: (b) => plate(b.plateNo) },
    { title: '车辆状态', width: 80, render: (b) => text(b.vehicleStatusText) },
    { title: '状态', width: 76, render: (b) => <Tag code={b.status} text={b.statusText} /> },
    { title: '临时权限', key: 'permitStatusText', width: 80 },
  ]
  return (
    <Modal title="访客台账" icon="IdCard" width="min(1160px, 96vw)" onClose={onClose}>
      <div className="access-dialog">
        <FilterBar
          right={can(permissions, 'data:export') && (
            <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>
              {exporting.busy ? '导出中…' : '导出'}
            </button>
          )}
        >
          <input className="inp" type="date" aria-label="到访日期" value={q.date || ''} onChange={(e) => list.setFilter({ date: e.target.value })} />
          <select className="inp" aria-label="状态" value={q.status || ''} onChange={(e) => list.setFilter({ status: e.target.value })}>
            <option value="">全部状态</option>
            {STATUSES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <KeywordBox placeholder="姓名、单位、受访人、车牌" width={220} value={q.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} onRow={(b) => onPick(b.id)} empty="没有符合条件的预约" />
      </div>
    </Modal>
  )
}

export function BookingForm({ onClose, onSaved }) {
  const hosts = useData(bookingHosts, [])
  const [form, setForm] = useState({
    visitorName: '', visitorPhone: '', company: '', hostUserId: '', reason: '', plateNo: '', date: today(), from: '', to: '',
  })
  const keyFor = useRef(newKeeper()).current
  const only = hosts.data?.length === 1 ? hosts.data[0].id : '' // 只能给自己约的人，直接选好
  const { busy, fields, error, submit } = useSubmit(async () => {
    const at = (t) => (form.date && t ? `${form.date}T${t}:00+08:00` : null)
    const { date, from, to, ...rest } = form
    const body = { ...rest, hostUserId: form.hostUserId || only || null, visitStart: at(from), visitEnd: at(to) }
    onSaved(await createBooking(body, keyFor(body)))
  })
  const bind = (k) => ({ className: 'inp', name: k, value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }) })
  return (
    <Modal title="新增访客预约" icon="UserPlus" width={520} onClose={busy ? undefined : onClose}>
      {hosts.error ? <ErrorBox error={hosts.error} onRetry={hosts.reload} /> : (
        <form onSubmit={submit}>
          <div className="access-form">
            <Field label="访客姓名" required error={fields.visitorName}><input {...bind('visitorName')} autoFocus maxLength={40} /></Field>
            <Field label="手机号" required error={fields.visitorPhone}><input {...bind('visitorPhone')} inputMode="numeric" maxLength={11} /></Field>
            <Field label="单位" error={fields.company}><input {...bind('company')} maxLength={100} /></Field>
            <Field label="受访人" required error={fields.hostUserId}>
              <select {...bind('hostUserId')} value={form.hostUserId || only} disabled={!hosts.data}>
                <option value="">{hosts.data ? '请选择' : '加载中…'}</option>
                {hosts.data?.map((h) => <option key={h.id} value={h.id}>{[h.name, h.departmentName].filter(Boolean).join(' · ')}</option>)}
              </select>
            </Field>
            <Field label="来访日期" required><input {...bind('date')} type="date" min={today()} required /></Field>
            <Field label="车牌" error={fields.plateNo}><input {...bind('plateNo')} maxLength={12} placeholder="不开车不填" /></Field>
            <Field label="到访时间" required error={fields.visitStart}><input {...bind('from')} type="time" /></Field>
            <Field label="离开时间" required error={fields.visitEnd}><input {...bind('to')} type="time" /></Field>
          </div>
          <Field label="来访事由" required error={fields.reason}><input {...bind('reason')} maxLength={200} /></Field>
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
            <button className="btn pri" disabled={busy || !hosts.data}>{busy ? '提交中…' : '提交'}</button>
          </div>
        </form>
      )}
    </Modal>
  )
}

const Brief = ({ b }) => (
  <div className="kv access-kv">
    <span>访客</span><b>{[b.visitorName, b.company].filter(Boolean).join(' · ')}</b>
    <span>预约时间</span><b>{visitTime(b)}</b>
    <span>受访人</span><b>{b.hostName}</b>
    <span>事由</span><b>{b.reason}</b>
    {b.plateNo && <><span>车牌</span><b>{plate(b.plateNo)}</b></>}
  </div>
)

export function ApproveDialog({ booking: b, onClose, onDone }) {
  const [parking, setParking] = useState(!!b.plateNo)
  return (
    <Confirm title="通过预约" okText="通过" onClose={onClose} onOk={async () => onDone(await approveBooking(b.id, parking))}>
      <Brief b={b} />
      {b.plateNo && (
        <label className="access-check">
          <input type="checkbox" checked={parking} onChange={(e) => setParking(e.target.checked)} />
          留一个车位
        </label>
      )}
    </Confirm>
  )
}

export function RejectDialog({ booking: b, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const { busy, fields, error, submit } = useSubmit(async () => onDone(await rejectBooking(b.id, reason)))
  return (
    <Modal title="拒绝预约" icon="UserX" width={420} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Brief b={b} />
        <div style={{ height: 12 }} />
        <Field label="拒绝原因" required error={fields.reason}>
          <textarea className="inp" rows={2} maxLength={200} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn danger" disabled={busy}>{busy ? '提交中…' : '拒绝'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function QrModal({ booking: b, onClose }) {
  return (
    <Modal title="访客通行码" icon="QrCode" width={360} onClose={onClose}
      foot={
        <>
          <a className="btn" href={b.qrCodeUrl} download={`通行码-${b.visitorName}.svg`}>保存图片</a>
          <button className="btn pri" onClick={onClose}>关闭</button>
        </>
      }
    >
      <div className="access-qr">
        <img src={b.qrCodeUrl} alt={b.visitorName + '的通行码'} />
        <b>{b.visitorName}</b>
        <span>{visitTime(b)}</span>
        {b.spaceNo && <span>车位 {b.spaceNo}</span>}
        <p className="muted">关掉后看不到这张码，请先发给访客。</p>
      </div>
    </Modal>
  )
}

const PASSAGES = {
  PERSON_IN: ['人员入园', 'PERSON', 'IN'],
  PERSON_OUT: ['人员离园', 'PERSON', 'OUT'],
  VEHICLE_IN: ['车辆入场', 'VEHICLE', 'IN'],
  VEHICLE_OUT: ['车辆出场', 'VEHICLE', 'OUT'],
}

export function BookingDetail({ id, turn, onQr, onClose, onChanged }) {
  const detail = useData((signal) => getBooking(id, signal), [id, turn])
  const records = useData((signal) => listRecords({ bookingId: id, sort: 'passedAt', pageSize: 50 }, signal), [id, turn])
  const [registering, setRegistering] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const b = detail.data
  const types = b ? Object.keys(PASSAGES).filter((k) => b.allowedActions.includes(k)) : []
  if (registering && types.length) {
    return <RegisterForm booking={b} types={types} onClose={() => setRegistering(false)} onSaved={() => {
      setRegistering(false)
      toast('已补登记', 'success')
      detail.reload()
      records.reload()
      onChanged()
    }} />
  }
  return (
    <Modal title="访客通行详情" icon="ScanLine" width="min(640px, 96vw)" onClose={onClose}
      foot={
        <>
          {!!types.length && <button className="btn" style={{ marginRight: 'auto' }} onClick={() => setRegistering(true)}>补登记</button>}
          {b?.allowedActions.includes('QR_CODE') && <button className="btn" onClick={() => setRenewing(true)}>重发通行码</button>}
          <button className="btn" onClick={onClose}>关闭</button>
        </>
      }
    >
      <Loaded from={detail}>
        {(v) => (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              <span className="muted">{v.bookingNo}</span>
              <Tag code={v.status} text={v.statusText} />
            </div>
            <Brief b={v} />
            {v.rejectReason && <div className="access-note">拒绝原因：{v.rejectReason}</div>}
            <div className="access-tiles">
              <div><span>入园</span><b>{v.arrivedAt ? hhmm(v.arrivedAt) : '—'}</b></div>
              <div><span>离园</span><b>{v.leftAt ? hhmm(v.leftAt) : '—'}</b></div>
              {v.plateNo && <div><span>车辆</span><b>{v.vehicleStatusText}</b></div>}
              {v.plateNo && <div><span>车位{v.spaceNo && ' ' + v.spaceNo}</span><b>{v.parkingStatusText}</b></div>}
              <div><span>临时权限</span><b>{v.permitStatusText}</b></div>
            </div>
            {v.vehicleInPark && v.leftAt && <div className="access-note">人已离园，车还在场。</div>}
          </>
        )}
      </Loaded>
      <h4 className="access-h4">通行记录</h4>
      <Loaded from={records}>
        {(d) => d.items.length ? d.items.map((r) => (
          <div key={r.id} className="access-event">
            <span className="num">{hhmm(r.passedAt)}</span>
            <b>{r.subjectTypeText}{r.directionText}</b>
            <span>{r.gateName}</span>
            <span>{r.result === 'PASSED' ? r.methodText : r.resultText}</span>
            {r.manualReason && <small>{r.manualByName}：{r.manualReason}</small>}
          </div>
        )) : <div className="muted">{text(null)}</div>}
      </Loaded>
      {renewing && (
        <Confirm title="重发通行码" okText="重发" onClose={() => setRenewing(false)}
          onOk={async () => {
            onQr(await renewQrCode(id))
            setRenewing(false)
          }}
        >
          之前发的码会马上失效。
        </Confirm>
      )}
    </Modal>
  )
}

function RegisterForm({ booking: b, types, onClose, onSaved }) {
  const gates = useData(listGates, [])
  const [type, setType] = useState(types[0])
  const [, subjectType, direction] = PASSAGES[type]
  const options = gates.data?.filter((g) => g.type === subjectType) || []
  const [form, setForm] = useState({ gateId: '', time: dateTime(new Date()).slice(0, 16).replace(' ', 'T'), reason: '' })
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = {
      bookingId: b.id, subjectType, direction, gateId: form.gateId || null, plateNo: subjectType === 'VEHICLE' ? b.plateNo : null,
      passedAt: form.time ? form.time + ':00+08:00' : null, reason: form.reason,
    }
    onSaved(await registerPassage(body, keyFor(body)))
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <Modal title="补登记通行" icon="ClipboardPenLine" width={460} onClose={busy ? undefined : onClose}>
      {gates.error ? <ErrorBox error={gates.error} onRetry={gates.reload} /> : (
        <form onSubmit={submit}>
          <div className="access-note">只补实际发生过、设备漏记的。</div>
          <div className="access-form">
            <Field label="补什么" required>
              <select className="inp" value={type} onChange={(e) => {
                setType(e.target.value)
                setForm({ ...form, gateId: '' })
              }}>
                {types.map((t) => <option key={t} value={t}>{PASSAGES[t][0]}</option>)}
              </select>
            </Field>
            <Field label="出入口" required error={fields.gateId}>
              <select className="inp" value={form.gateId} disabled={!gates.data} onChange={edit('gateId')}>
                <option value="">{gates.data ? '请选择' : '加载中…'}</option>
                {options.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="实际时间" required error={fields.passedAt}>
            <input className="inp" type="datetime-local" value={form.time} onChange={edit('time')} />
          </Field>
          <Field label="漏记原因" required error={fields.reason}>
            <textarea className="inp" rows={2} maxLength={200} value={form.reason} onChange={edit('reason')} />
          </Field>
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
            <button className="btn pri" disabled={busy || !gates.data}>{busy ? '保存中…' : '保存'}</button>
          </div>
        </form>
      )}
    </Modal>
  )
}
