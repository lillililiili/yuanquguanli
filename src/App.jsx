import { useEffect, useRef, useState } from 'react'
import Icon from './components/Icon'
import { Confirm, Empty, ErrorBox, NoPermission, Seg } from './components/base'
import ChangePassword from './components/ChangePassword'
import Login from './pages/Login'
import { HEADER_TOOLS, TABS } from './pages/registry'
import { NAV, OTHER, openPages, openTabs, pickTab } from './nav'
import { can, logout, restore, useSession } from './session'
import { go, leaving, ui } from './bus'
import { get } from './api/request'
import { dateTime } from './format'

// 手机：触屏且短边小于 768
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 768
/** 手机上登录、“我的工单”和“事件中心”按手机宽度显示，其他页面按电脑宽度显示，可以双指放大 */
const fitPhone = (narrow) => {
  if (PHONE) document.querySelector('meta[name=viewport]').content = narrow ? 'width=device-width, initial-scale=1' : 'width=1366'
}

function useRoute() {
  const parse = () => {
    const [path] = location.hash.replace(/^#\/?/, '').split('?')
    const [page, ...params] = path.split('/')
    return { page, params: params.map(decodeURIComponent) }
  }
  const [r, setR] = useState(parse)
  useEffect(() => {
    const fn = (e) => {
      if (leaving.guard) {
        const to = location.hash
        history.replaceState(null, '', new URL(e.oldURL).hash || '#/')
        return ui.emit('leaving', to)
      }
      setR(parse())
    }
    window.addEventListener('hashchange', fn)
    return () => window.removeEventListener('hashchange', fn)
  }, [])
  return r
}

const PHONE_PAGES = [...OTHER, ...NAV].filter((p) => ['mobile', 'events'].includes(p.key))

function Logo() {
  return (
    <div className="logo" onClick={() => go('#/')}>
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="#fff" strokeWidth="1.3">
        <circle cx="20" cy="20" r="17" />
        <ellipse cx="20" cy="20" rx="7.5" ry="17" />
        <path d="M3 20h34M4.6 13h30.8M4.6 27h30.8M20 3v34M9 7.2Q20 10 31 7.2M9 32.8Q20 30 31 32.8" />
      </svg>
      <div className="ttl">数智园区管控平台</div>
    </div>
  )
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  const [date, time] = dateTime(now).split(' ')
  return (
    <div className="clock">
      <b>{time}</b>
      <div>{date}</div>
    </div>
  )
}

function FullScreen() {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const fn = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', fn)
    return () => document.removeEventListener('fullscreenchange', fn)
  }, [])
  const name = full ? '退出全屏' : '全屏'
  return (
    <button className="hbtn" title={name} aria-label={name}
      onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}>
      <Icon name={full ? 'Minimize' : 'Maximize'} size={18} />
    </button>
  )
}

function Header({ page, user, permissions, onPassword, onLogout }) {
  const [menu, setMenu] = useState(false)
  const pick = (fn) => () => {
    setMenu(false)
    fn()
  }
  return (
    <div className="hdr">
      <Logo />
      <nav className="nav">
        {openPages(NAV, TABS, permissions).map((p) => (
          <a key={p.key} href={'#/' + p.key} className={page === p.key ? 'on' : ''}>{p.name}</a>
        ))}
      </nav>
      <nav className="phone-nav">
        {openPages(PHONE_PAGES, TABS, permissions).map((p) => (
          <a key={p.key} href={'#/' + p.key} className={page === p.key ? 'on' : ''}>{p.name}</a>
        ))}
      </nav>
      <div className="htools">
        {HEADER_TOOLS.filter((t) => can(permissions, t.need)).map((t, i) => <t.Component key={i} />)}
        <Clock />
        {can(permissions, 'system:manage') && (
          <button className="hbtn" onClick={() => go('#/system')} title="系统管理">
            <Icon name="Settings" size={18} />
          </button>
        )}
        {document.fullscreenEnabled && <FullScreen />}
        <div style={{ position: 'relative' }}>
          <button className="avatar" aria-label="用户菜单" onClick={() => setMenu(!menu)}>
            <Icon name="User" size={18} />
          </button>
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              <div style={{ padding: '10px 14px 8px' }}>
                <b>{user.realName}</b>
                <div className="muted" style={{ fontSize: 12 }}>
                  {[user.departmentName, user.roleName].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="hr" />
              <button className="mi menu-button" onClick={pick(onPassword)}>
                <Icon name="KeyRound" />
                修改密码
              </button>
              <button className="mi menu-button" onClick={pick(onLogout)}>
                <Icon name="LogOut" />
                退出登录
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** 断网时页面上还是旧数，要说清楚停在几点。断着的时候每 5 秒试一次，通了就收起来 */
function Offline() {
  const [since, setSince] = useState(null)
  const last = useRef(Date.now())
  useEffect(() => {
    const change = (ok) => {
      if (ok) last.current = Date.now()
      setSince((s) => (ok ? null : s ?? last.current))
    }
    const stop = ui.on('network', change)
    const lost = () => change(false)
    window.addEventListener('offline', lost)
    return () => {
      stop()
      window.removeEventListener('offline', lost)
    }
  }, [])
  useEffect(() => {
    if (since == null) return
    const probe = () => get('/auth/me').then(() => dispatchEvent(new Event('online')), () => {})
    const t = setInterval(probe, 5000)
    return () => clearInterval(t)
  }, [since])
  if (since == null) return null
  return <div className="net-off" role="status"><Icon name="WifiOff" size={16} />网络断开，数据停在 {dateTime(since).slice(11, 16)}</div>
}

function Toasts() {
  const [list, setList] = useState([])
  useEffect(
    () =>
      ui.on('toast', (t) => {
        setList((l) => [...l, t].slice(-4))
        setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 3800)
      }),
    [],
  )
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className={'toast ' + t.type}>
          <Icon
            name={t.type === 'alarm' ? 'Siren' : t.type === 'success' ? 'CircleCheck' : 'Info'}
            size={17}
            color={t.type === 'alarm' ? '#e5484d' : '#0a8f80'}
          />
          {t.text}
        </div>
      ))}
    </div>
  )
}

function Main({ page, params, permissions }) {
  if (!TABS.some((t) => t.page === page)) return <Empty text="没有这个页面" />
  const tabs = openTabs(TABS, page, permissions)
  if (!tabs.length) return <NoPermission />
  if (TABS.some((t) => t.page === page && t.tab === params[0]) && !tabs.some((t) => t.tab === params[0])) return <NoPermission />
  const { tab, params: rest } = pickTab(tabs, params)
  return (
    <div className="tab-page">
      {tabs.length > 1 && (
        <Seg items={tabs.map((t) => [t.tab, t.name])} value={tab.tab} onChange={(t) => go(`#/${page}/${t}`)} />
      )}
      <tab.Component key={tab.tab} params={rest} />
    </div>
  )
}

function Workspace({ user, permissions, away }) {
  const route = useRoute()
  const pages = openPages([...NAV, ...OTHER], TABS, permissions)
  const first = (PHONE && pages.find((p) => p.key === 'mobile')) || pages[0]
  const page = route.page || first?.key
  const [dialog, setDialog] = useState(null)
  const mainRef = useRef(null)
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [page])
  useEffect(() => fitPhone(away || page === 'mobile' || page === 'events'), [page, away])
  const [target, setTarget] = useState(null) // 有没保存的修改，想去的地址先记着
  useEffect(() => ui.on('leaving', setTarget), [])
  return (
    <div className={'app route-' + page + (away ? ' away' : '')} inert={away ? '' : undefined}>
      {page !== 'screen' && (
        <Header page={page} user={user} permissions={permissions}
          onPassword={() => setDialog('password')} onLogout={() => setDialog('logout')} />
      )}
      <div className="main" ref={mainRef}>
        {user.mustChangePassword ? null
          : page ? <Main key={page} page={page} params={route.params} permissions={permissions} />
            : <Empty text="还没有你能用的页面" />}
      </div>
      {user.mustChangePassword ? <ChangePassword forced onLogout={logout} />
        : dialog === 'password' && <ChangePassword onClose={() => setDialog(null)} />}
      {target && (
        <Confirm title="还没保存" okText="不保存，离开" danger onClose={() => setTarget(null)}
          onOk={() => {
            leaving.guard = false
            setTarget(null)
            location.hash = target
          }}>离开后，改的内容就没了。</Confirm>
      )}
      {dialog === 'logout' && (
        <Confirm title="退出登录" okText="退出" onOk={logout} onClose={() => setDialog(null)}>没保存的内容会丢失。</Confirm>
      )}
    </div>
  )
}

export default function App() {
  const s = useSession()
  useEffect(() => {
    restore()
  }, [])
  useEffect(() => {
    if (s.status !== 'in' || s.expired) fitPhone(true)
  }, [s.status, s.expired])
  return (
    <>
      {s.status === 'loading' && <Empty text="加载中…" icon="Loader" />}
      {s.status === 'error' && <ErrorBox error={{ message: s.notice, http: 0 }} onRetry={restore} />}
      {s.status === 'out' && <Login />}
      {s.status === 'in' && (
        <Workspace key={s.user.id} user={s.user} permissions={s.permissions} away={s.expired} />
      )}
      {s.expired && <Login />}
      <Offline />
      <Toasts />
    </>
  )
}
