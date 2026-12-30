// 系统设置：园区名称、登录有效时间、事件通知发给谁
import { useEffect, useState } from 'react'
import { getSettings, saveSettings, userOptions } from '../../api/system'
import { toast } from '../../bus'
import { Card, ErrorBox, Field, Loading, useLeaveGuard, useSubmit } from '../../components/base'
import './settings.css'

export const meta = { page: 'system', tab: 'settings', name: '系统设置', order: 60, need: 'system:manage' }

const LEVELS = [['URGENT', '紧急事件'], ['IMPORTANT', '重要事件'], ['NORMAL', '一般事件']]

export default function Settings() {
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [people, setPeople] = useState([])
  const [loadError, setLoadError] = useState(null)
  const show = (s) => {
    setSaved(s)
    setForm(s)
  }
  const load = () => {
    setLoadError(null)
    Promise.all([getSettings(), userOptions({ permission: 'event:view' })]).then(([s, list]) => {
      setPeople(list)
      show(s)
    }, setLoadError)
  }
  useEffect(load, [])
  const { busy, fields, error, submit } = useSubmit(async () => {
    show(await saveSettings({ ...form, sessionHours: form.sessionHours === '' ? null : Number(form.sessionHours) }))
    toast('已保存', 'success')
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const setReceivers = (level, ids) => setForm({ ...form, notifyReceivers: { ...form.notifyReceivers, [level]: ids } })
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  useLeaveGuard(dirty)

  return (
    <div className="page">
      <Card title="系统设置">
        {loadError ? (
          <ErrorBox error={loadError} onRetry={load} />
        ) : !form ? (
          <Loading on style={{ minHeight: 160 }} />
        ) : (
          <form className="settings-form" onSubmit={submit}>
            <Field label="园区名称" required error={fields.parkName}>
              <input className="inp" name="parkName" maxLength={30} value={form.parkName} onChange={edit('parkName')} />
            </Field>
            <Field label="登录后几小时要重新登录" required error={fields.sessionHours}>
              <input className="inp" name="sessionHours" type="number" min={1} max={24} value={form.sessionHours} onChange={edit('sessionHours')} />
            </Field>
            <div className="settings-line">
              <span>通知方式</span>
              <span className="tag green">站内</span>
              <span className="tag gray">短信未接入</span>
            </div>
            {LEVELS.map(([level, name]) => {
              const ids = form.notifyReceivers[level]
              return (
                <div className="settings-line" key={level} role="group" aria-label={name + '通知'}>
                  <span>{name}通知</span>
                  {ids.map((id) => {
                    const p = people.find((x) => x.id === id)
                    return p && (
                      <span className="tag blue" key={id}>
                        {p.realName}
                        <button type="button" aria-label={'去掉' + p.realName} disabled={busy}
                          onClick={() => setReceivers(level, ids.filter((x) => x !== id))}>×</button>
                      </span>
                    )
                  })}
                  <select className="inp" aria-label={name + '添加人'} value="" disabled={busy}
                    onChange={(e) => setReceivers(level, [...ids, e.target.value])}>
                    <option value="">添加人</option>
                    {people.filter((p) => !ids.includes(p.id)).map((p) => (
                      <option key={p.id} value={p.id}>{[p.realName, p.departmentName].filter(Boolean).join(' · ')}</option>
                    ))}
                  </select>
                </div>
              )
            })}
            {(fields.notifyReceivers || fields.notifyChannels || error) && (
              <div className="form-error" role="alert">{fields.notifyReceivers || fields.notifyChannels || error.message}</div>
            )}
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn pri" disabled={!dirty || busy}>{busy ? '保存中…' : '保存'}</button>
              <button type="button" className="btn" disabled={!dirty || busy} onClick={() => setForm(saved)}>撤销修改</button>
            </div>
          </form>
        )}
      </Card>
    </div>
  )
}
