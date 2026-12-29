// 日报：选一天，看已生成的，或再生成一版
import { useEffect, useRef, useState } from 'react'
import { createReport, exportReport, listReports } from '../../api/ai'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { dateTime } from '../../format'
import { Empty, ErrorBox, Field, Loading, Modal, useSubmit } from '../../components/base'

const today = () => dateTime(new Date()).slice(0, 10)
const show = (v) => v == null || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : String(v)

export default function Daily({ canExport, onClose, onGo }) {
  const [date, setDate] = useState(today)
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)
  const [id, setId] = useState(null)
  const [turn, setTurn] = useState(0)
  const keeper = useRef(null)
  keeper.current ||= newKeeper()

  useEffect(() => {
    let live = true
    setList(null)
    setError(null)
    listReports({ type: 'DAILY', reportDate: date, pageSize: 100 }).then(
      (d) => {
        if (!live) return
        setList(d.items)
        setId(d.items[0]?.id)
      },
      (e) => live && setError(e),
    )
    return () => { live = false }
  }, [date, turn])

  const make = useSubmit(async () => {
    // 每成功一次就是新的一版，所以把已有版数也算进防重复编号
    const body = { type: 'DAILY', reportDate: date }
    await createReport(body, keeper.current({ ...body, after: list?.[0]?.version }))
    toast('日报已生成', 'success')
    setTurn((n) => n + 1)
  })
  const out = useSubmit(() => exportReport(id))
  const r = list?.find((x) => x.id === id)
  const failed = make.error || out.error

  return (
    <Modal title="园区运行日报" icon="FileText" width={720} onClose={onClose}>
      <div className="daily-bar">
        <Field label="日期" error={make.fields.reportDate}>
          <input className="inp" type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        {list?.length > 1 && (
          <Field label="版本">
            <select className="inp" value={id} onChange={(e) => setId(e.target.value)}>
              {list.map((x) => <option key={x.id} value={x.id}>第 {x.version} 版</option>)}
            </select>
          </Field>
        )}
        <span className="grow" />
        {canExport && r && <button className="btn" disabled={out.busy} onClick={out.submit}>{out.busy ? '导出中…' : '导出'}</button>}
        <button className="btn pri" disabled={make.busy || !list} onClick={make.submit}>{make.busy ? '生成中…' : list?.length ? '重新生成' : '生成日报'}</button>
      </div>
      {failed && <div className="form-error" role="alert">{failed.message}</div>}
      {error ? <ErrorBox error={error} onRetry={() => setTurn((n) => n + 1)} /> : !list ? <Loading on><div style={{ height: 160 }} /></Loading>
        : !r ? <Empty text="这一天还没有日报" /> : (
          <div className="daily">
            <div className="muted">数据到 {dateTime(r.dataUntil).slice(0, 16)}，{r.createdByName || '系统'}生成</div>
            {r.content.incomplete && <div className="form-error">有的模块没取到数据，可稍后重新生成</div>}
            {r.content.summary && <blockquote>{r.content.summary}<small>{r.content.modelName} 生成</small></blockquote>}
            {!r.content.sections.length && <Empty text="没有你能看的内容" />}
            {r.content.sections.map((s) => (
              <section key={s.title}>
                <h4>{s.title}<button className="btn sm ghost" onClick={() => onGo(s.path)}>查看</button></h4>
                <dl>{s.data.map((d) => <div key={d.name}><dt>{d.name}</dt><dd>{show(d.value)}</dd></div>)}</dl>
              </section>
            ))}
          </div>
        )}
    </Modal>
  )
}
