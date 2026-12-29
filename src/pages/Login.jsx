import { useState } from 'react'
import { login, useSession } from '../session'
import { useSubmit } from '../components/base'
import aerial from '../assets/aerial.jpg'

export default function Login() {
  const { notice } = useSession()
  const [form, setForm] = useState({ username: '', password: '', remember: false })
  const [show, setShow] = useState(false)
  const { busy, fields, error, submit } = useSubmit(async () => {
    try {
      await login(form)
    } catch (e) {
      setForm((f) => ({ ...f, password: '' }))
      throw e
    }
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return (
    <div className="login">
      <div className="lft">
        <div className="login-photo" aria-hidden="true">
          <div style={{ width: 'max(100cqw,145.2915cqh)', aspectRatio: '1620/1115' }}>
            <img alt="" src={aerial} style={{ width: '145.74074%' }} />
            <span className="park-sign" style={{ left: '65.12%', top: '57.55%', width: '5.19%', height: '2.34%' }} />
          </div>
        </div>
        <div className="login-overview">
          <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: 4 }}>数智园区管控平台</div>
        </div>
      </div>
      <div style={{ display: 'grid' }}>
        <form className="box" onSubmit={submit}>
          <h1>账号登录</h1>
          <label className="login-field">
            账号
            <input name="username" required autoFocus autoComplete="username" maxLength={40}
              value={form.username} onChange={edit('username')} />
          </label>
          <label className="login-field">
            密码
            <input name="password" type={show ? 'text' : 'password'} required autoComplete="current-password"
              maxLength={128} value={form.password} onChange={edit('password')} />
            <button type="button" className="login-reveal" onClick={() => setShow(!show)}>{show ? '隐藏' : '显示'}</button>
          </label>
          <div id="login-error" role="alert">{error?.message || Object.values(fields)[0] || (!busy && notice)}</div>
          <label className="row" style={{ gap: 7, margin: '0 0 20px', fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={form.remember} onChange={edit('remember')} style={{ width: 15, height: 15 }} />
            7 天内不用再登录
          </label>
          <button type="submit" className="btn pri lg" disabled={busy}
            style={{ width: '100%', height: 45, justifyContent: 'center', fontSize: 16 }}>
            {busy ? '登录中…' : '登录'}
          </button>
        </form>
      </div>
    </div>
  )
}
