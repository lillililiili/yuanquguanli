import { useState } from 'react'
import { changePassword } from '../api/system'
import { restore } from '../session'
import { toast } from '../bus'
import { Field, Modal, useSubmit } from './base'

/** 改密码。forced 时不能关，改完才能用别的功能 */
export default function ChangePassword({ forced, onClose, onLogout }) {
  const [form, setForm] = useState({ oldPassword: '', newPassword: '', again: '' })
  const { busy, fields, error, submit } = useSubmit(async () => {
    if (form.newPassword !== form.again) {
      throw Object.assign(new Error(), { fields: { again: '两次输入的不一样' } })
    }
    await changePassword({ oldPassword: form.oldPassword, newPassword: form.newPassword })
    toast('密码已修改，其他设备上的登录已退出', 'success')
    if (forced) await restore()
    else onClose()
  })
  const input = (k, complete) => (
    <input className="inp" type="password" required maxLength={72} autoComplete={complete}
      value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
  )
  return (
    <Modal title={forced ? '请先修改初始密码' : '修改密码'} icon="KeyRound" width={400} onClose={forced ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="原密码" error={fields.oldPassword}>{input('oldPassword', 'current-password')}</Field>
        <Field label="新密码（10 位以上，有字母和数字）" error={fields.newPassword}>{input('newPassword', 'new-password')}</Field>
        <Field label="再输一次新密码" error={fields.again}>{input('again', 'new-password')}</Field>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
          <button type="button" className="btn" disabled={busy} onClick={forced ? onLogout : onClose}>
            {forced ? '退出登录' : '取消'}
          </button>
          <button className="btn pri" disabled={busy}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </form>
    </Modal>
  )
}
