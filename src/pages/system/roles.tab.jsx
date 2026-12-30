// 角色权限。左边选角色，右边勾权限，保存后马上生效。
import { useEffect, useState } from 'react'
import { listRoles, permissionOptions, saveRolePermissions } from '../../api/system'
import { toast } from '../../bus'
import { Card, ErrorBox, Loading, useLeaveGuard, useSubmit } from '../../components/base'
import Icon from '../../components/Icon'
import './roles.css'

export const meta = { page: 'system', tab: 'roles', name: '角色权限', order: 30, need: 'system:manage' }

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x))

export default function Roles() {
  const [roles, setRoles] = useState(null)
  const [options, setOptions] = useState([])
  const [loadError, setLoadError] = useState(null)
  const [current, setCurrent] = useState(null)
  const [draft, setDraft] = useState([])

  const load = async () => {
    setLoadError(null)
    try {
      const [list, names] = await Promise.all([listRoles(), permissionOptions()])
      const role = list.find((r) => r.code === current) || list[0]
      setRoles(list)
      setOptions(names)
      setCurrent(role.code)
      setDraft(role.permissions)
    } catch (e) {
      setLoadError(e)
    }
  }
  useEffect(() => {
    load()
  }, [])

  const role = roles?.find((r) => r.code === current)
  const dirty = !!role && !same(draft, role.permissions)
  useLeaveGuard(dirty)
  const { busy, error, submit } = useSubmit(async () => {
    const saved = await saveRolePermissions(role.code, draft, role.permissions)
    setRoles(roles.map((r) => (r.code === saved.code ? saved : r)))
    setDraft(saved.permissions)
    toast('已保存', 'success')
  })
  const pick = (r) => {
    if (r.code === current) return
    if (dirty) return toast('先保存或撤销修改，再看别的角色')
    setCurrent(r.code)
    setDraft(r.permissions)
  }
  const toggle = (code) => setDraft(draft.includes(code) ? draft.filter((x) => x !== code) : [...draft, code])

  return (
    <div className="page">
      <Card title="角色权限">
        {loadError ? (
          <ErrorBox error={loadError} onRetry={load} />
        ) : !role ? (
          <Loading on style={{ minHeight: 160 }} />
        ) : (
          <div className="roles-layout">
            <div className="roles-list">
              {roles.map((r) => (
                <button key={r.code} className={r.code === current ? 'on' : ''} aria-pressed={r.code === current}
                  disabled={busy} onClick={() => pick(r)}>
                  <Icon name="Shield" size={16} color="#0a8f80" />
                  <b className="grow">{r.name}</b>
                  <span className="muted num">{r.userCount} 人</span>
                </button>
              ))}
            </div>
            <div>
              <div className="row roles-head">
                <b>{role.name}</b>
                <span className="muted">
                  {draft.length}/{options.length} 项 · 数据范围：{role.dataScopeText}
                </span>
                {role.editable ? (
                  <div className="row" style={{ marginLeft: 'auto' }}>
                    <button className="btn" disabled={!dirty || busy} onClick={() => setDraft(role.permissions)}>撤销修改</button>
                    <button className="btn pri" disabled={!dirty || busy} onClick={submit}>{busy ? '保存中…' : '保存'}</button>
                  </div>
                ) : (
                  <span className="muted" style={{ marginLeft: 'auto' }}>固定有全部权限</span>
                )}
              </div>
              {error && (
                <div className="form-error" role="alert" style={{ marginBottom: 10 }}>
                  {error.message}{' '}
                  {error.code === 40901 && <button className="link-btn" onClick={load}>刷新</button>}
                </div>
              )}
              <div className="roles-grid">
                {options.map((o) => (
                  <label key={o.code} className={draft.includes(o.code) ? 'on' : ''}>
                    <input type="checkbox" disabled={!role.editable || busy} checked={draft.includes(o.code)}
                      onChange={() => toggle(o.code)} />
                    {o.name}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
