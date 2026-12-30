import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { Card, Empty, ErrorBox, Loading, StatusTag } from '../../components/base'
import { getEvent } from '../../api/event'
import { getOrder } from '../../api/work'
import { go, toast } from '../../bus'
import { dateTime, text } from '../../format'
import { can, useSession } from '../../session'
import { LevelTag, Photos, reading } from '../events/parts'
import '../events/events.css'
import { withPending } from './outbox'
import { shrink } from './photo'

const MAX_PHOTOS = 9
const NAMES = { accept: '接单', arrive: '到场', submit: '处置结果' }

/** 一张工单和现场要做的事。order 是手上已有的内容，先显示它再取新的 */
export default function Task({ id, turn, order, onLoaded, onDropped, outbox }) {
  const { permissions } = useSession()
  const [error, setError] = useState(null)
  const [advice, setAdvice] = useState([])
  const load = useCallback(() => {
    return getOrder(id).then((o) => {
      setError(null)
      onLoaded(o)
    }, setError)
  }, [id, onLoaded])
  useEffect(() => {
    load()
  }, [load, turn])
  const eventId = order?.eventId
  useEffect(() => {
    if (!eventId || !can(permissions, 'event:view')) return
    const abort = new AbortController()
    getEvent(eventId, abort.signal).then((e) => setAdvice(e.analysis?.suggestions || []), () => {}) // 只是参考，取不到就不显示
    return () => abort.abort()
  }, [eventId, permissions])

  const back = <button className="btn mo-back" onClick={() => go('#/mobile')}><Icon name="ChevronLeft" />全部工单</button>
  if (!order || error?.http === 404) { // 404：改派给别人了，或者本来就不是自己的
    const left = outbox.items.filter((x) => x.orderId === id)
    return (
      <>
        {back}
        <Card>
          {error?.http === 404 ? <Empty icon="UserX" text="这张工单不归你处理了，可能已改派给别人" />
            : error ? <ErrorBox error={error} onRetry={load} /> : <Loading on style={{ minHeight: 160 }} />}
          {error?.http === 404 && left.map((x) => (
            <div key={x.id} className="mo-failed">
              {NAMES[x.action]}没传上去{x.result && `：${x.result}`}
              <button className="link-btn danger" onClick={() => outbox.drop(x).then(onDropped)}>不传了</button>
            </div>
          ))}
        </Card>
      </>
    )
  }
  const o = withPending(order, outbox.items)
  const pending = outbox.items.filter((x) => x.orderId === id)
  const failed = pending.find((x) => x.error)
  const returned = o.allowedActions.includes('SUBMIT') && order.logs.findLast((l) => l.action === '复核退回')
  const step = async (action, more) => {
    try {
      await outbox.add({ orderId: id, action, ...more })
      return true
    } catch {
      toast('手机存储空间不够，没存下，请清理后再试', 'alarm')
      return false
    }
  }
  return (
    <>
      {back}
      <Card title={o.title} right={<StatusTag code={o.status} text={o.statusText} />}>
        {o.levelText && (
          <div className="mo-alarm" data-level={o.level}>
            <LevelTag e={o} />
            {o.triggerValue != null && (
              <span>报警时 <b className="num">{reading(o.triggerValue, o.unit)}</b>{o.threshold != null && `，阈值 ${reading(o.threshold, o.unit)}`}</span>
            )}
          </div>
        )}
        <dl className="mo-facts">
          <div><dt>工单</dt><dd className="num">{o.orderNo}</dd></div>
          <div><dt>位置</dt><dd>{text(o.location)}</dd></div>
          <div><dt>设备</dt><dd>{o.deviceName ? `${o.deviceName}（${o.assetNo}）` : '—'}</dd></div>
          <div><dt>派单时间</dt><dd className="num">{dateTime(o.createdAt)}</dd></div>
        </dl>
        {o.content && <p className="mo-text">{o.content}</p>}
        {advice.length > 0 && <><h4>处置建议</h4><ol className="ev-suggestions">{advice.map((x) => <li key={x}>{x}</li>)}</ol></>}
      </Card>
      {failed ? (
        <Card title={NAMES[failed.action] + '没传上去'}>
          <div className="mo-failed" role="alert">{failed.error}</div>
          {failed.result && <p className="mo-text">{failed.result}</p>}
          <div className="mo-buttons">
            <button className="btn" onClick={() => outbox.drop(failed).then(load).then(onDropped)}>不传了</button>
            <button className="btn pri" onClick={() => outbox.retry(failed)}>重新上传</button>
          </div>
        </Card>
      ) : pending.length > 0 && (
        <div className="mo-offline" role="status">
          <Icon name="CloudUpload" size={16} />
          {outbox.sending ? '正在上传…' : pending.map((x) => NAMES[x.action]).join('、') + '已存在手机里，连上网会自动上传'}
        </div>
      )}
      {!failed && o.allowedActions.some((a) => ['ACCEPT', 'ARRIVE', 'SUBMIT'].includes(a)) && (
        <Card title="现场处置">
          {returned && <div className="mo-failed">复核退回：{returned.content}</div>}
          {o.allowedActions.includes('ACCEPT') && <Once text="接单" onClick={() => step('accept')} />}
          {o.allowedActions.includes('ARRIVE') && <Once text="我已到场" onClick={() => step('arrive')} />}
          {o.allowedActions.includes('SUBMIT') && <Result onSubmit={(more) => step('submit', more)} />}
        </Card>
      )}
      {o.result && !o.allowedActions.includes('SUBMIT') && <Card title="处置结果"><p className="mo-text">{o.result}</p></Card>}
      {o.closeReason && <Card title="关闭原因"><p className="mo-text">{o.closeReason}</p></Card>}
      {o.files.length > 0 && <Card title="现场照片"><Photos files={o.files} logs={order.logs} /></Card>}
      {o.logs.length > 0 && <Card title="处理过程">
        <ol className="mo-logs">
          {o.logs.map((l, i) => (
            <li key={i}><time className="num">{dateTime(l.happenedAt).slice(5)}</time><b>{l.action}</b><span>{l.operatorName}</span></li>
          ))}
        </ol>
      </Card>}
    </>
  )
}

/** 大按钮，点了没返回前不能再点 */
function Once({ text: name, onClick, disabled }) {
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  const click = async () => {
    if (running.current) return
    running.current = true
    setBusy(true)
    await onClick()
    running.current = false
    if (alive.current) setBusy(false)
  }
  return <button className="btn pri mo-big" disabled={busy || disabled} onClick={click}>{busy ? '提交中…' : name}</button>
}

function Result({ onSubmit }) {
  const [result, setResult] = useState('')
  const [photos, setPhotos] = useState([])
  const [reading, setReading] = useState(false)
  const [empty, setEmpty] = useState(false)
  const shown = useRef([])
  shown.current = photos
  useEffect(() => () => shown.current.forEach((p) => URL.revokeObjectURL(p.url)), [])

  const pick = async (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    if (files.length > MAX_PHOTOS - photos.length) toast(`最多 ${MAX_PHOTOS} 张，多的没有加`)
    setReading(true)
    for (const f of files.slice(0, MAX_PHOTOS - photos.length)) {
      try {
        const p = await shrink(f)
        setPhotos((all) => [...all, { ...p, url: URL.createObjectURL(p.blob) }])
      } catch {
        toast(`${f.name} 打不开，请换一张`, 'alarm')
      }
    }
    setReading(false)
  }
  const remove = (p) => {
    URL.revokeObjectURL(p.url)
    setPhotos((all) => all.filter((x) => x !== p))
  }
  const submit = () => {
    setEmpty(!result.trim())
    if (result.trim()) return onSubmit({ result: result.trim(), photos: photos.map(({ url, ...p }) => p) })
  }
  return (
    <>
      <label className="form-field">
        <span>处置结果<i aria-hidden="true"> *</i></span>
        <textarea className="inp" rows={4} maxLength={1000} placeholder="查到什么、做了什么、现在怎么样" value={result} onChange={(e) => setResult(e.target.value)} />
        {empty && !result.trim() && <em role="alert">请填处置结果</em>}
      </label>
      <div className="mo-photos">
        {photos.map((p, i) => (
          <figure key={p.url}><img src={p.url} alt={`照片 ${i + 1}`} /><button type="button" aria-label={`去掉照片 ${i + 1}`} onClick={() => remove(p)}><Icon name="X" size={14} /></button></figure>
        ))}
        {photos.length < MAX_PHOTOS && (
          <>
            <label className="mo-add"><Icon name="Camera" size={22} />{reading ? '处理中…' : '拍照'}
              <input type="file" accept="image/*" capture="environment" disabled={reading} onChange={pick} />
            </label>
            <label className="mo-add"><Icon name="Images" size={22} />从相册选
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={reading} onChange={pick} />
            </label>
          </>
        )}
      </div>
      <Once text="提交结果" disabled={reading} onClick={async () => submit()} />
    </>
  )
}
