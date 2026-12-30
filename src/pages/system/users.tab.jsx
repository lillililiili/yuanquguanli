// 用户：建账号、分角色、启停、重置密码
import { useEffect, useState } from 'react'
import {
  departmentOptions, exportUsers, listRoles, listUsers, resetUserPassword, saveUser, setUserStatus, unlockUser,
} from '../../api/system'
import { toast } from '../../bus'
import { can, useSession } from '../../session'
import { dateTime } from '../../format'
import {
  Card, Confirm, CopyId, DataTable, ErrorBox, Field, FilterBar, KeywordBox, Modal, StatusTag, Switch, useList, useSubmit,
} from '../../components/base'

export const meta = { page: 'system', tab: 'users', name: '用户', order: 10, need: 'system:manage' }

const SUPER = 'SUPER_ADMIN'

export default function Users() {
  const { user: me, permissions } = useSession()
  const list = useList(listUsers)
  const [roles, setRoles] = useState([])
  const [dialog, setDialog] = useState(null) // { type: edit / stop / reset / password, row }
  const close = () => setDialog(null)
  const { page, pageSize, ...filter } = list.query
  const exporting = useSubmit(() => exportUsers(filter))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  useEffect(() => {
    listRoles().then(setRoles, () => toast('角色没取到，请刷新页面', 'alarm'))
  }, [])

  const done = (text) => {
    close()
    toast(text, 'success')
    list.reload()
  }
  const enable = async (row) => {
    try {
      await setUserStatus(row.id, 'ENABLED')
      done('已启用')
    } catch (e) {
      toast(e.message, 'alarm')
    }
  }
  const unlock = async (row) => {
    try {
      await unlockUser(row.id)
      done('已解锁，用原来的密码就能登录')
    } catch (e) {
      toast(e.message, 'alarm')
    }
  }
  const editable = (r) => r.roleCode !== SUPER || me.roleCode === SUPER

  const columns = [
    { title: '账号', key: 'username' },
    { title: '姓名', render: (r) => <b>{r.realName}</b> },
    { title: '部门', key: 'departmentName' },
    { title: '角色', render: (r) => <span className="tag blue">{r.roleName}</span> },
    { title: '手机', key: 'phoneMasked' },
    { title: '最近登录', width: 170, render: (r) => dateTime(r.lastLoginAt) },
    {
      title: '状态',
      width: 130,
      render: (r) => r.lockedUntil ? (
        <span className="tag red" title="密码输错太多次">已锁定到 {dateTime(r.lockedUntil).slice(11, 16)}</span>
      ) :
        r.id === me.id || !editable(r) ? (
          <StatusTag code={r.status} text={r.statusText} />
        ) : (
          <span title={r.statusText}>
            <Switch on={r.status === 'ENABLED'} onChange={(on) => (on ? enable(r) : setDialog({ type: 'stop', row: r }))} />
          </span>
        ),
    },
    {
      title: '操作',
      width: 190,
      render: (r) =>
        editable(r) && (
          <>
            <button className="link-btn" onClick={() => setDialog({ type: 'edit', row: r })}>修改</button>
            {r.lockedUntil && <button className="link-btn" onClick={() => unlock(r)}>解锁</button>}
            {r.id !== me.id && (
              <button className="link-btn" onClick={() => setDialog({ type: 'reset', row: r })}>重置密码</button>
            )}
          </>
        ),
    },
  ]
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="用户" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar
          right={
            <>
              {can(permissions, 'data:export') && (
                <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>
                  {exporting.busy ? '导出中…' : '导出'}
                </button>
              )}
              <button className="btn pri" onClick={() => setDialog({ type: 'edit', row: {} })}>新增用户</button>
            </>
          }
        >
          <select className="inp" aria-label="角色" value={list.query.roleCode || ''} onChange={(e) => list.setFilter({ roleCode: e.target.value })}>
            <option value="">全部角色</option>
            {roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
          </select>
          <select className="inp" aria-label="状态" value={list.query.status || ''} onChange={(e) => list.setFilter({ status: e.target.value })}>
            <option value="">全部状态</option>
            <option value="ENABLED">启用</option>
            <option value="DISABLED">停用</option>
          </select>
          <KeywordBox placeholder="账号 / 姓名 / 部门" value={list.query.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} empty="没有找到" />
      </Card>
      {dialog?.type === 'edit' && (
        <EditUser
          row={dialog.row}
          me={me}
          onClose={close}
          onSaved={(created) => {
            done('已保存')
            if (created) setDialog({ type: 'password', row: created.user, password: created.initialPassword })
          }}
        />
      )}
      {dialog?.type === 'stop' && (
        <Confirm title={`停用“${dialog.row.realName}”`} okText="停用" danger onClose={close}
          onOk={async () => {
            await setUserStatus(dialog.row.id, 'DISABLED')
            done('已停用')
          }}>
          停用后马上下线，不能再登录。名下没做完的工单要另外改派。
        </Confirm>
      )}
      {dialog?.type === 'reset' && (
        <Confirm title={`重置“${dialog.row.realName}”的密码`} okText="重置" danger onClose={close}
          onOk={async () => {
            const { initialPassword } = await resetUserPassword(dialog.row.id)
            setDialog({ type: 'password', row: dialog.row, password: initialPassword })
          }}>
          原密码马上失效，这个人会下线。
        </Confirm>
      )}
      {dialog?.type === 'password' && (
        <Modal title="初始密码" icon="KeyRound" width={420}
          foot={<button className="btn pri" onClick={close}>我已记下</button>}>
          <div className="kv" style={{ fontSize: 14 }}>
            <span>账号</span>
            <b>{dialog.row.username}</b>
            <span>密码</span>
            <b><CopyId value={dialog.password} /></b>
          </div>
          <p className="muted" style={{ marginBottom: 0 }}>只显示这一次。第一次登录要改密码。</p>
        </Modal>
      )}
    </div>
  )
}

function EditUser({ row, me, onClose, onSaved }) {
  const isNew = !row.id
  const [form, setForm] = useState({
    username: row.username || '', realName: row.realName || '', phone: '', departmentId: row.departmentId || '', roleCode: row.roleCode || '',
  })
  const [clearPhone, setClearPhone] = useState(false)
  const [options, setOptions] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const load = () => {
    setLoadError(null)
    Promise.all([departmentOptions(), listRoles()]).then(([departments, roles]) => setOptions({ departments, roles }), setLoadError)
  }
  useEffect(load, [])
  const { busy, fields, error, submit } = useSubmit(async () => {
    const saved = await saveUser(row.id, {
      username: form.username.trim(),
      realName: form.realName,
      phone: form.phone.trim() || (clearPhone ? '' : null), // null 表示不改
      departmentId: form.departmentId || null,
      roleCode: form.roleCode,
    })
    onSaved(isNew ? saved : null)
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <Modal title={isNew ? '新增用户' : '修改用户'} icon="UserCog" width={440} onClose={busy ? undefined : onClose}>
      {loadError ? (
        <ErrorBox error={loadError} onRetry={load} />
      ) : (
        <form onSubmit={submit}>
          <Field label="账号" required error={fields.username}>
            <input className="inp" name="username" autoFocus={isNew} disabled={!isNew} maxLength={40} autoComplete="off"
              value={form.username} onChange={edit('username')} />
          </Field>
          <Field label="姓名" required error={fields.realName}>
            <input className="inp" name="realName" maxLength={40} value={form.realName} onChange={edit('realName')} />
          </Field>
          <Field label="角色" required error={fields.roleCode}>
            <select className="inp" name="roleCode" disabled={!options || row.id === me.id} value={options ? form.roleCode : ''} onChange={edit('roleCode')}>
              <option value="">{options ? '请选择' : '加载中…'}</option>
              {options?.roles.filter((r) => r.code !== SUPER || me.roleCode === SUPER)
                .map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="部门" error={fields.departmentId}>
            <select className="inp" name="departmentId" disabled={!options} value={options ? form.departmentId : ''} onChange={edit('departmentId')}>
              <option value="">{options ? '不选' : '加载中…'}</option>
              {options?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="手机" error={fields.phone}>
            <input className="inp" name="phone" inputMode="numeric" maxLength={11} disabled={clearPhone}
              placeholder={row.phoneMasked && !clearPhone ? `${row.phoneMasked}，不填就不改` : ''}
              value={form.phone} onChange={edit('phone')} />
          </Field>
          {row.phoneMasked && (
            <label className="row" style={{ fontSize: 13, margin: '-6px 0 14px' }}>
              <input type="checkbox" checked={clearPhone}
                onChange={(e) => {
                  setClearPhone(e.target.checked)
                  setForm({ ...form, phone: '' })
                }} />
              删掉手机号
            </label>
          )}
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
            <button className="btn pri" disabled={busy || !options}>{busy ? '保存中…' : '保存'}</button>
          </div>
        </form>
      )}
    </Modal>
  )
}
