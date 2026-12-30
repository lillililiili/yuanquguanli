import { useCallback, useEffect, useRef, useState } from 'react'
import { DetailModal, ErrorBox, Field, Loading, Modal, StatusTag, useSubmit } from '../../components/base'
import { closeOrder, getOrder, reassignOrder } from '../../api/work'
import { go, toast } from '../../bus'
import { dateTime, num, text } from '../../format'
import { can, useSession } from '../../session'
import { Pick } from '../events/PlacePicker'
import { Photos } from '../events/parts'
import '../events/events.css'
import { Buttons, people, TypeIcon } from './parts'

const CHANGED_BY_OTHERS = [40901, 40902]

/** 一张工单的内容和过程。值班调度在这里改派、关闭 */
export default function OrderDetail({ id, team, onClose, onChanged }) {
  const [o, setOrder] = useState(null)
  const [error, setError] = useState(null)
  const [doing, setDoing] = useState(null) // REASSIGN / CLOSE
  const { permissions } = useSession()
  const latest = useRef(0)
  const load = useCallback(() => {
    const mine = ++latest.current
    setError(null)
    getOrder(id).then((d) => mine === latest.current && setOrder(d), (e) => mine === latest.current && setError(e))
  }, [id])
  useEffect(() => {
    load()
    return () => { latest.current++ }
  }, [load])

  const act = async (request, done) => {
    try {
      const d = await request()
      latest.current++
      setOrder(d)
      toast(done, 'success')
    } catch (e) {
      if (!CHANGED_BY_OTHERS.includes(e.code)) throw e
      toast(e.message, 'alarm')
      load()
    }
    setDoing(null)
    onChanged()
  }
  if (doing) {
    const Form = doing === 'CLOSE' ? CloseForm : ReassignForm
    return <Form o={o} team={team} act={act} onClose={() => setDoing(null)} />
  }
  const allowed = (a) => o.allowedActions.includes(a)
  return (
    <DetailModal title={o ? o.title : '工单'} icon="ClipboardList" onClose={onClose}>
      {error ? <ErrorBox error={error} onRetry={load} /> : (
        <Loading on={!o} style={{ minHeight: 160 }}>
          {o && (
            <>
              <div className="wo-intro">
                <TypeIcon code={o.type} />
                <div className="grow"><b className="num">{o.orderNo}</b><small className="wo-sub">{o.typeText}</small></div>
                <StatusTag code={o.status} text={o.statusText} />
                {allowed('REASSIGN') && <button className="btn" onClick={() => setDoing('REASSIGN')}>改派</button>}
                {allowed('CLOSE') && <button className="btn" onClick={() => setDoing('CLOSE')}>关闭工单</button>}
              </div>
              <dl className="wo-facts">
                <Fact name="负责人">{o.assigneeName}</Fact>
                <Fact name="设备">{o.deviceName ? `${o.deviceName}（${o.assetNo}）` : '—'}</Fact>
                <Fact name="位置">{text(o.location)}</Fact>
                {o.eventId && (
                  <Fact name="事件">
                    {can(permissions, 'event:view')
                      ? <button className="link-btn num" onClick={() => go('#/events/pending/' + o.eventId)}>{o.eventNo}</button> : o.eventNo}
                  </Fact>
                )}
                {o.durationMinutes != null && <Fact name="用时">{num(o.durationMinutes)} 分钟</Fact>}
              </dl>
              {o.content && <Block title="要做什么">{o.content}</Block>}
              {o.result && <Block title="处置结果">{o.result}</Block>}
              <Photos files={o.files} logs={o.logs} />
              <h4 className="wo-h4">处理过程</h4>
              <ol className="wo-logs">
                {o.logs.map((l, i) => (
                  <li key={i}>
                    <time className="num">{dateTime(l.happenedAt)}</time><b>{l.action}</b><span>{l.operatorName}</span>
                    {l.content && l.content !== o.content && l.content !== o.result && <p>{l.content}</p>}
                  </li>
                ))}
              </ol>
            </>
          )}
        </Loading>
      )}
    </DetailModal>
  )
}

const Fact = ({ name, children }) => <div><dt>{name}</dt><dd>{children}</dd></div>
const Block = ({ title, children }) => <><h4 className="wo-h4">{title}</h4><div className="wo-text">{children}</div></>

function ReassignForm({ o, team, act, onClose }) {
  const [assigneeId, setAssignee] = useState('')
  const [reason, setReason] = useState('')
  const { busy, fields, error, submit } = useSubmit(() =>
    act(() => reassignOrder(o.id, { assigneeId: assigneeId || null, reason, version: o.version }), '已改派'))
  return (
    <Modal title={'改派：' + o.title} icon="UserRoundPen" width={460} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Pick label="新负责人" required error={fields.assigneeId} value={assigneeId} onChange={(e) => setAssignee(e.target.value)}
          items={people(team?.filter((p) => p.realName !== o.assigneeName))} />
        <Reason label="改派原因" error={fields.reason} value={reason} onChange={setReason} />
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Buttons busy={busy} text="改派" onClose={onClose} />
      </form>
    </Modal>
  )
}

function CloseForm({ o, act, onClose }) {
  const [reason, setReason] = useState('')
  const { busy, fields, error, submit } = useSubmit(() => act(() => closeOrder(o.id, { reason, version: o.version }), '工单已关闭'))
  return (
    <Modal title={'关闭：' + o.title} icon="CircleX" width={460} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <p className="muted" style={{ marginTop: 0 }}>没做完也不用做了才关闭，关闭后不能再打开。</p>
        <Reason label="关闭原因" error={fields.reason} value={reason} onChange={setReason} />
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Buttons busy={busy} text="关闭工单" danger onClose={onClose} />
      </form>
    </Modal>
  )
}

const Reason = ({ label, error, value, onChange }) => (
  <Field label={label} required error={error}>
    <textarea className="inp" rows={3} maxLength={300} value={value} onChange={(e) => onChange(e.target.value)} />
  </Field>
)
