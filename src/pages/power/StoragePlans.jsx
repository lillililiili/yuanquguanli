import { useRef, useState } from 'react'
import { cancelStoragePlan, confirmStoragePlan, createStoragePlan } from '../../api/power'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { Confirm, DetailModal, Empty, ErrorBox, Field, Loading, Modal, StatusTag, useSubmit } from '../../components/base'
import { dateTime, num, text } from '../../format'
import { withUnit } from './OneLine'

const clock = (t) => dateTime(t).slice(11, 16)
export const today = () => dateTime(new Date()).slice(0, 10)
const plain = (v) => num(v, Number(v) % 1 ? 1 : 0)
const canCancel = (p) => ['PENDING', 'SENT', 'RUNNING'].includes(p.status) && !p.cancelling
const toTime = (v) => (v ? v + ':00+08:00' : null)

/** 某一天的充放电计划。list 是 useLoad 的结果 */
export default function StoragePlans({ list, storages, control, onDay }) {
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState(null)
  const [sending, setSending] = useState(null)
  const [cancelling, setCancelling] = useState(null)
  const sendKey = useRef(newKeeper()).current
  const done = (message) => {
    toast(message, 'success')
    list.reload()
  }
  return (
    <>
      <div className="pw-plans">
        {list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : (
          <Loading on={!list.data} style={{ minHeight: 80 }}>
            {list.data?.items.length === 0 && <Empty text="这一天没有计划" />}
            {list.data?.items.map((p) => (
              <div key={p.id} className="pw-plan">
                <button className="pw-plan-main" onClick={() => setViewing(p)} aria-label={'查看 ' + p.planNo}>
                  <span className="num">{clock(p.startAt)}–{clock(p.endAt)}</span>
                  <b>{p.modeText} {num(p.powerKw, 1)} kW</b>
                  <StatusTag code={p.status} text={p.cancelling ? '取消中' : p.statusText} />
                </button>
                {control && canCancel(p) && (
                  <span className="pw-plan-do">
                    {p.status === 'PENDING' && <button className="link-btn" onClick={() => setSending(p)}>下发</button>}
                    <button className="link-btn danger" onClick={() => setCancelling(p)}>取消</button>
                  </span>
                )}
              </div>
            ))}
          </Loading>
        )}
      </div>
      {control && storages.length > 0 && (
        <button className="btn pri pw-new" onClick={() => setCreating(true)}>新建充放电计划</button>
      )}
      {creating && (
        <CreatePlan storages={storages} onClose={() => setCreating(false)}
          onSaved={(p) => {
            setCreating(false)
            onDay(dateTime(p.startAt).slice(0, 10)) // 列表跳到计划那一天
            done('已保存，下发后才会执行')
          }} />
      )}
      {sending && (
        <Confirm title={`下发 ${sending.planNo}`} okText="下发" onClose={() => setSending(null)}
          onOk={async () => {
            await confirmStoragePlan(sending.id, sendKey(sending.id))
            setSending(null)
            done('已下发')
          }}>
          储能将在 {dateTime(sending.startAt).slice(0, 16)} 到 {clock(sending.endAt)} {sending.modeText} {num(sending.powerKw, 1)} kW。
        </Confirm>
      )}
      {cancelling && (
        <CancelPlan plan={cancelling} onClose={() => setCancelling(null)}
          onSaved={(p) => {
            setCancelling(null)
            done(p.cancelling ? '已发给储能系统，等它答复' : '已取消')
          }} />
      )}
      {viewing && <PlanDetail plan={viewing} onClose={() => setViewing(null)} />}
    </>
  )
}

function PlanDetail({ plan: p, onClose }) {
  const rows = [
    ['状态', p.cancelling ? '取消中' : p.statusText],
    ['时间', `${dateTime(p.startAt).slice(0, 16)} 到 ${dateTime(p.endAt).slice(0, 16)}`],
    ['方式', p.modeText],
    ['计划功率', withUnit(p.powerKw, 1, 'kW')],
    ['电量范围', `${num(p.minSocPct, 1)}% 到 ${num(p.maxSocPct, 1)}%`],
    ['实测电量', withUnit(p.actualEnergyKwh, 1, 'kWh')],
    ['编制人', text(p.createdByName)],
    ['下发人', text(p.confirmedByName)],
    ['下发时间', dateTime(p.confirmedAt)],
  ]
  if (p.cancelReason) rows.push(['取消原因', p.cancelReason])
  if (p.failReason) rows.push([p.status === 'FAILED' ? '失败原因' : '说明', p.failReason])
  return (
    <DetailModal title={p.planNo} icon="BatteryCharging" onClose={onClose}>
      <div className="kv pw-kv">{rows.flatMap(([k, v]) => [<span key={k}>{k}</span>, <span key={k + '值'}>{v}</span>])}</div>
    </DetailModal>
  )
}

function CancelPlan({ plan, onClose, onSaved }) {
  const [reason, setReason] = useState('')
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = { reason }
    onSaved(await cancelStoragePlan(plan.id, body, keyFor(body)))
  })
  return (
    <Modal title={`取消 ${plan.planNo}`} icon="TriangleAlert" width={420} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="取消原因" required error={fields.reason}>
          <input className="inp" name="reason" autoFocus maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Foot busy={busy} onClose={onClose} okText="取消计划" />
      </form>
    </Modal>
  )
}

const Foot = ({ busy, off, onClose, okText }) => (
  <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
    <button type="button" className="btn" disabled={busy} onClick={onClose}>返回</button>
    <button className="btn pri" disabled={busy || off}>{busy ? '处理中…' : okText}</button>
  </div>
)

function CreatePlan({ storages, onClose, onSaved }) {
  const [form, setForm] = useState({
    nodeId: storages[0].id, mode: 'DISCHARGE', powerKw: '', startAt: '', endAt: '', minSocPct: '', maxSocPct: '',
  })
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const n = (v) => (v === '' ? null : Number(v))
    const body = {
      ...form, powerKw: n(form.powerKw), minSocPct: n(form.minSocPct), maxSocPct: n(form.maxSocPct),
      startAt: toTime(form.startAt), endAt: toTime(form.endAt),
    }
    onSaved(await createStoragePlan(body, keyFor(body)))
  })
  const max = storages.find((s) => s.id === form.nodeId)?.ratedCapacityKva
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const input = (k, label, props) => (
    <Field label={label} required error={fields[k]}>
      <input className="inp" name={k} value={form[k]} onChange={edit(k)} {...props} />
    </Field>
  )
  return (
    <Modal title="新建充放电计划" icon="BatteryCharging" width={520} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit} noValidate>
        <div className="pw-form">
          {storages.length > 1 && (
            <Field label="储能" required error={fields.nodeId}>
              <select className="inp" name="nodeId" value={form.nodeId} onChange={edit('nodeId')}>
                {storages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="方式" required error={fields.mode}>
            <select className="inp" name="mode" value={form.mode} onChange={edit('mode')}>
              <option value="DISCHARGE">放电</option>
              <option value="CHARGE">充电</option>
            </select>
          </Field>
          {input('powerKw', '功率（kW）', { type: 'number', min: 0, step: 'any', placeholder: max == null ? '' : `最大 ${plain(max)}` })}
          {input('startAt', '开始时间', { type: 'datetime-local' })}
          {input('endAt', '结束时间', { type: 'datetime-local' })}
          {input('minSocPct', '最低电量（%）', { type: 'number', min: 0, max: 100, step: 'any' })}
          {input('maxSocPct', '最高电量（%）', { type: 'number', min: 0, max: 100, step: 'any' })}
        </div>
        {max == null && <p className="form-error" role="alert">还没登记这套储能的最大功率，不能建计划。请管理员到“基础资料”的接线图元件里填。</p>}
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Foot busy={busy} off={max == null} onClose={onClose} okText="保存" />
      </form>
    </Modal>
  )
}
