import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { ErrorBox, Field, Loading, Modal, useSubmit } from '../../components/base'
import { archiveEvent, dispatchEvent, eventPeople, falseAlarm, notifyEvent, reviewEvent } from '../../api/event'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { dateTime } from '../../format'
import { Photos, minutesOf, reading } from './parts'

/** 右下角：现在该做什么。按钮按后端给的 allowedActions 显示 */
export default function ActionPanel({ e, act }) {
  const can = (a) => e.allowedActions.includes(a)
  const [asking, setAsking] = useState(false)
  return (
    <>
      {can('NOTIFY') ? <Notify e={e} act={act} />
        : can('DISPATCH') ? <Dispatch e={e} act={act} />
          : can('REVIEW') ? <Review e={e} act={act} />
            : can('ARCHIVE') ? <Archive e={e} act={act} />
              : <Now e={e} />}
      {can('FALSE_ALARM') && <button className="link-btn danger ev-false" onClick={() => setAsking(true)}>误报归档</button>}
      {asking && <FalseAlarm e={e} act={act} onClose={() => setAsking(false)} />}
    </>
  )
}

function Heading({ icon, children }) {
  return <div className="ev-heading"><Icon name={icon} size={18} />{children}</div>
}

function Submit({ busy, disabled, icon, children }) {
  return (
    <button className="btn pri lg ev-submit" disabled={busy || disabled}>
      <Icon name={icon} size={16} />{busy ? '提交中…' : children}
    </button>
  )
}

function usePeople() {
  const [state, setState] = useState({ people: null, error: null })
  const load = () => {
    setState({ people: null, error: null })
    eventPeople().then((people) => setState({ people, error: null }), (error) => setState({ people: null, error }))
  }
  useEffect(load, [])
  return { ...state, load }
}

function People({ type, state, load, filter = () => true, picked, onPick }) {
  if (state.error) return <ErrorBox error={state.error} onRetry={state.load} />
  if (!state.people) return <Loading on style={{ minHeight: 90 }} />
  return (
    <div className="ev-people">
      {state.people.filter(filter).map((p) => (
        <label key={p.id} className={picked.includes(p.id) ? 'on' : ''}>
          <input type={type} name="person" checked={picked.includes(p.id)} onChange={() => onPick(p.id)} />
          <b>{p.realName}</b><span className="muted">{[p.departmentName, load && `手上 ${p.openCount} 单`].filter(Boolean).join('，')}</span>
        </label>
      ))}
    </div>
  )
}

function Notify({ e, act }) {
  const people = usePeople()
  const [picked, setPicked] = useState(e.defaultReceiverIds)
  const { busy, fields, error, submit } = useSubmit(async () => {
    await act(() => notifyEvent(e.id, { receiverIds: picked, channels: ['IN_APP'], version: e.version }))
  })
  const wrong = Object.values(fields)[0]
  return (
    <form onSubmit={submit}>
      <Heading icon="Megaphone">发站内通知</Heading>
      <People type="checkbox" state={people} picked={picked}
        onPick={(id) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])} />
      {(wrong || error) && <div className="form-error" role="alert">{wrong || error.message}</div>}
      <Submit busy={busy} disabled={!picked.length} icon="Send">{picked.length ? `通知 ${picked.length} 人` : '请选通知谁'}</Submit>
    </form>
  )
}

function Dispatch({ e, act }) {
  const people = usePeople()
  const [who, setWho] = useState('')
  const [content, setContent] = useState('')
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = { assigneeId: who, content, version: e.version }
    await act(() => dispatchEvent(e.id, body, keyFor(body)))
  })
  return (
    <form onSubmit={submit}>
      <Heading icon="Send">派单</Heading>
      <People type="radio" load state={people} filter={(p) => p.canHandle} picked={[who]} onPick={setWho} />
      <Field label="处置要求" error={fields.content}>
        <textarea className="inp" rows={2} maxLength={1000} value={content} onChange={(x) => setContent(x.target.value)} />
      </Field>
      {(fields.assigneeId || error) && <div className="form-error" role="alert">{fields.assigneeId || error.message}</div>}
      <Submit busy={busy} disabled={!who} icon="Send">{who ? '确认派单' : '请选负责人'}</Submit>
    </form>
  )
}

function Review({ e, act }) {
  const [comment, setComment] = useState('')
  const [passed, setPassed] = useState(null)
  const { busy, fields, error, submit } = useSubmit(async () => {
    await act(() => reviewEvent(e.id, { passed, comment, version: e.version }))
  })
  return (
    <form onSubmit={submit}>
      <Heading icon="ClipboardCheck">复核</Heading>
      <Handled e={e} />
      <Photos files={e.files} logs={e.timelines} />
      <Field label="复核意见（退回必填）" error={fields.comment}>
        <textarea className="inp" rows={3} maxLength={500} value={comment} onChange={(x) => setComment(x.target.value)} />
      </Field>
      {error && <div className="form-error" role="alert">{error.message}</div>}
      <div className="row ev-buttons">
        <button className="btn lg" disabled={busy} onClick={() => setPassed(false)}>退回重做</button>
        <button className="btn pri lg" disabled={busy} onClick={() => setPassed(true)}>{busy ? '提交中…' : '复核通过'}</button>
      </div>
    </form>
  )
}

function Archive({ e, act }) {
  const { busy, error, submit } = useSubmit(async () => {
    await act(() => archiveEvent(e.id, { version: e.version }))
    toast('已归档', 'success')
  })
  return (
    <form onSubmit={submit}>
      <Heading icon="Archive">归档</Heading>
      <Handled e={e} />
      {e.reviewComment && <p className="ev-note"><b>复核意见</b>{e.reviewComment}</p>}
      <StillOn e={e} />
      {error && <div className="form-error" role="alert">{error.message}</div>}
      <Submit busy={busy} icon="Archive">归档，之后不能再改</Submit>
    </form>
  )
}

/** 设备还没恢复就归档，先说清楚会怎样 */
function StillOn({ e }) {
  if (!e.alarmActive) return null
  const now = reading(e.currentValue, e.unit)
  return <p className="ev-still" role="alert"><Icon name="TriangleAlert" size={16} />{now ? `现在 ${now}，还在超限。` : '告警还没恢复。'}归档后会重新报一条。</p>
}

function Handled({ e }) {
  return <p className="ev-note"><b>{e.assigneeName}的处置结果</b>{e.handleResult}</p>
}

/** 没有操作可做时，只说现在到哪了 */
function Now({ e }) {
  if (e.status === 'ARCHIVED') {
    const wrong = e.closeType === 'FALSE_ALARM'
    return (
      <>
        <Heading icon="BadgeCheck">{e.closeTypeText}</Heading>
        <div className="kv ev-kv">
          <span>归档时间</span><span className="num">{dateTime(e.archivedAt)}</span>
          {!wrong && <><span>用时</span><span className="num">{minutesOf(e)} 分钟</span></>}
          {e.assigneeName && <><span>负责人</span><span>{e.assigneeName}</span></>}
          {wrong ? <><span>误报原因</span><span>{e.falseAlarmReason}</span></> : <><span>处置结果</span><span>{e.handleResult}</span></>}
          {e.reviewComment && <><span>复核意见</span><span>{e.reviewComment}</span></>}
        </div>
      </>
    )
  }
  if (!e.assigneeName) {
    return <Heading icon="Hourglass">{e.allowedActions.length ? '先填左边的研判' : '等值班调度处理'}</Heading>
  }
  return (
    <>
      <Heading icon="UserRound">{e.assigneeName}</Heading>
      <div className="kv ev-kv">
        <span>部门</span><span>{e.assigneeDepartment || '—'}</span>
        <span>工单</span><span className="num">{e.workOrderNo}</span>
        {e.returnCount > 0 && e.status === 'HANDLING' && <><span>第 {e.returnCount} 次退回</span><span>{e.reviewComment}</span></>}
      </div>
    </>
  )
}

function FalseAlarm({ e, act, onClose }) {
  const [reason, setReason] = useState('')
  const { busy, fields, error, submit } = useSubmit(async () => {
    await act(() => falseAlarm(e.id, { reason, version: e.version }))
    onClose()
  })
  return (
    <Modal title="误报归档" icon="TriangleAlert" width={440} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="误报原因" required error={fields.reason}>
          <textarea className="inp" autoFocus rows={3} maxLength={300} value={reason} onChange={(x) => setReason(x.target.value)} />
        </Field>
        <StillOn e={e} />
        <p className="muted" style={{ margin: '0 0 14px', fontSize: 13 }}>{e.workOrderNo ? `工单 ${e.workOrderNo} 会一起关闭，` : ''}归档后不能再改。</p>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn danger" disabled={busy}>{busy ? '归档中…' : '按误报归档'}</button>
        </div>
      </form>
    </Modal>
  )
}
