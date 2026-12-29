import { useState } from 'react'
import Icon from '../../components/Icon'
import { Empty, Field, StatusTag, useSubmit } from '../../components/base'
import { analyzeEvent } from '../../api/event'
import { toast } from '../../bus'
import { dateTime, num } from '../../format'
import { reading } from './parts'

const RISKS = [['HIGH', '高'], ['MEDIUM', '中'], ['LOW', '低']]

export default function Analysis({ e, act }) {
  const a = e.analysis
  const can = e.allowedActions.includes('ANALYZE')
  const [editing, setEditing] = useState(!a && can)
  const value = reading(e.triggerValue, e.unit)
  return (
    <div className="card ev-insights">
      <div className="row">
        <div className="ev-heading"><Icon name="ScanSearch" size={19} />研判</div>
        {a && !editing && (
          <div className="row" style={{ marginLeft: 'auto', gap: 10 }}>
            <StatusTag code={a.riskLevel} text={`${a.riskLevelText}风险${a.riskScore == null ? '' : ' · ' + num(a.riskScore) + ' 分'}`} />
            {can && <button className="link-btn" onClick={() => setEditing(true)}>重新研判</button>}
          </div>
        )}
      </div>
      {value && (
        <div className="ev-overview">
          <div><span>触发值</span><strong className="num">{value}</strong></div>
          {e.threshold != null && <div><span>阈值</span><strong className="num ev-limit">{reading(e.threshold, e.unit)}</strong></div>}
        </div>
      )}
      {editing ? <AnalysisForm e={e} act={act} onClose={a ? () => setEditing(false) : null} />
        : a ? <Result a={a} /> : <Empty text="还没有研判" />}
    </div>
  )
}

function Result({ a }) {
  const causes = [...a.causes].sort((x, y) => (y.weightPct ?? -1) - (x.weightPct ?? -1))
  return (
    <>
      <p className="ev-conclusion">{a.summary}</p>
      {causes.length > 0 && (
        <>
          <div className="ev-subhead"><Icon name="GitBranch" size={17} />原因</div>
          <div className="ev-reasons">
            {causes.map((x) => (
              <div className="ev-reason" key={x.text}>
                <span className="num">{x.weightPct == null ? '—' : num(x.weightPct) + '%'}</span>
                <i><i style={{ width: (x.weightPct ?? 0) + '%' }} /></i>
                <span>{x.text}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {a.suggestions.length > 0 && (
        <>
          <div className="ev-subhead"><Icon name="ListChecks" size={17} />处置建议</div>
          <ol className="ev-suggestions">{a.suggestions.map((x) => <li key={x}>{x}</li>)}</ol>
        </>
      )}
      <div className="ev-info" style={{ marginTop: 14 }}>
        {[a.sourceText + '研判', a.modelName, dateTime(a.confirmedAt), a.version > 1 && `第 ${a.version} 次`].filter(Boolean).join(' · ')}
      </div>
    </>
  )
}

function AnalysisForm({ e, act, onClose }) {
  const a = e.analysis
  const [form, setForm] = useState(() => ({
    riskLevel: a?.riskLevel || '',
    summary: a?.summary || '',
    causes: a?.causes.length ? a.causes.map((c) => ({ text: c.text, weightPct: c.weightPct ?? '' })) : [{ text: '', weightPct: '' }],
    suggestions: a?.suggestions.join('\n') || '',
  }))
  const set = (next) => setForm((f) => ({ ...f, ...next }))
  const setCause = (i, next) => set({ causes: form.causes.map((c, n) => (n === i ? { ...c, ...next } : c)) })
  const { busy, fields, error, submit } = useSubmit(async () => {
    await act(() => analyzeEvent(e.id, {
      riskLevel: form.riskLevel || null,
      summary: form.summary,
      causes: form.causes.filter((c) => c.text.trim())
        .map((c) => ({ text: c.text.trim(), weightPct: c.weightPct === '' ? null : Number(c.weightPct) })),
      suggestions: form.suggestions.split('\n').map((s) => s.trim()).filter(Boolean),
      version: e.version,
    }))
    toast('研判已保存', 'success')
    onClose?.()
  })
  const errorOf = (name) => fields[name] || Object.entries(fields).find(([k]) => k.startsWith(name + '['))?.[1]
  return (
    <form onSubmit={submit} style={{ marginTop: 14 }}>
      <fieldset className="form-field ev-risk">
        <legend>风险等级<i aria-hidden="true"> *</i></legend>
        {RISKS.map(([code, name]) => (
          <label key={code}>
            <input type="radio" name="riskLevel" checked={form.riskLevel === code} onChange={() => set({ riskLevel: code })} />{name}
          </label>
        ))}
        {fields.riskLevel && <em role="alert">{fields.riskLevel}</em>}
      </fieldset>
      <Field label="结论" required error={fields.summary}>
        <textarea className="inp" name="summary" rows={3} maxLength={1000} value={form.summary} onChange={(x) => set({ summary: x.target.value })} />
      </Field>
      <div className="form-field" role="group" aria-label="原因和占比">
        <span>原因和占比</span>
        {form.causes.map((c, i) => (
          <div className="row ev-cause" key={i}>
            <input className="inp" aria-label={`原因 ${i + 1}`} maxLength={200} value={c.text} onChange={(x) => setCause(i, { text: x.target.value })} />
            <input className="inp" aria-label={`占比 ${i + 1}`} type="number" min={0} max={100} value={c.weightPct} onChange={(x) => setCause(i, { weightPct: x.target.value })} />
            <span>%</span>
          </div>
        ))}
        {errorOf('causes') && <em role="alert">{errorOf('causes')}</em>}
        {form.causes.length < 10 && (
          <button type="button" className="link-btn" onClick={() => set({ causes: [...form.causes, { text: '', weightPct: '' }] })}>加一条原因</button>
        )}
      </div>
      <Field label="处置建议（一行一条）" error={errorOf('suggestions')}>
        <textarea className="inp" name="suggestions" rows={3} value={form.suggestions} onChange={(x) => set({ suggestions: x.target.value })} />
      </Field>
      {error && <div className="form-error" role="alert">{error.message}</div>}
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        {onClose && <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>}
        <button className="btn pri" disabled={busy}>{busy ? '保存中…' : '保存研判'}</button>
      </div>
    </form>
  )
}
