import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import Icon from './components/Icon'
import { Confirm, Empty, ErrorBox, NoPermission, Seg } from './components/base'
import ChangePassword from './components/ChangePassword'
import Login from './pages/Login'
import { HEADER_TOOLS, TABS } from './pages/registry'
import { NAV, OTHER, findPage, openPages, openTabs, pickTab } from './nav'
import { can, logout, restore, useSession } from './session'
import { go, ui } from './bus'
import { dateTime } from './format'

const DEV = import.meta.env.DEV
// 假页面只在本机开发时加载；正式打包时这一行变成 null，假数据不会进包
const FakePage = DEV ? lazy(() => import('./fakePages')) : null

// 手机：触屏且短边小于 768
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 768

function useRoute() {
  const parse = () => {
    const [path] = location.hash.replace(/^#\/?/, '').split('?')
    const [page, ...params] = path.split('/')
    return { page, params: params.map(decodeURIComponent) }
  }
  const [r, setR] = useState(parse)
  useEffect(() => {
    const fn = () => setR(parse())
    window.addEventListener('hashchange', fn)
    return () => window.removeEventListener('hashchange', fn)
  }, [])
  return r
}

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
        {openPages(NAV, TABS, permissions, DEV).map((p) => (
          <a key={p.key} href={'#/' + p.key} className={page === p.key ? 'on' : ''}>{p.name}</a>
        ))}
      </nav>
      <div className="htools">
        {DEV && (
          <>
            <button className="open-park-screen" title="园区大屏（假数据）" onClick={() => go('#/screen/' + (page || 'home'))}>
              <Icon name="Monitor" size={16} />
              <span>大屏</span>
            </button>
            <button className="hbtn" onClick={() => ui.emit('openAI')} title="AI 助手（假数据）">
              <Icon name="Sparkles" size={19} />
            </button>
          </>
        )}
        {HEADER_TOOLS.filter((t) => can(permissions, t.need)).map((t, i) => <t.Component key={i} />)}
        <Clock />
        {can(permissions, 'system:manage') && (
          <button className="hbtn" onClick={() => go('#/system')} title="系统管理">
            <Icon name="Settings" size={18} />
          </button>
        )}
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
  // 本机开发时，old- 开头的地址看原来的假页面，例 #/old-ops
  const old = DEV && page.startsWith('old-')
  const key = old ? page.slice(4) : page
  const p = findPage(key)
  const done = TABS.some((t) => t.page === key)
  if (!p || !(done || DEV)) return <Empty text="没有这个页面" />
  if (done && !old) {
    const tabs = openTabs(TABS, key, permissions)
    if (!tabs.length) return <NoPermission />
    const { tab, params: rest } = pickTab(tabs, params)
    return (
      <div className="tab-page">
        {tabs.length > 1 && (
          <Seg items={tabs.map((t) => [t.tab, t.name])} value={tab.tab} onChange={(t) => go(`#/${key}/${t}`)} />
        )}
        <tab.Component key={tab.tab} params={rest} />
      </div>
    )
  }
  if (!can(permissions, p.need)) return <NoPermission />
  return (
    <Suspense fallback={<Empty text="加载中…" icon="Loader" />}>
      <FakePage page={key} params={params} />
    </Suspense>
  )
}

function Workspace({ user, permissions }) {
  const route = useRoute()
  const pages = openPages([...NAV, ...OTHER], TABS, permissions, DEV)
  const first = (PHONE && pages.find((p) => p.key === 'mobile')) || pages[0]
  const page = route.page || first?.key
  const [dialog, setDialog] = useState(null)
  const mainRef = useRef(null)
  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [page])
  // 手机上“我的工单”按手机宽度显示，其他页面按电脑宽度显示，可以双指放大
  useEffect(() => {
    if (PHONE) document.querySelector('meta[name=viewport]').content = page === 'mobile' ? 'width=device-width, initial-scale=1' : 'width=1366'
  }, [page])
  const fake = DEV && page && (page.startsWith('old-') || (findPage(page) && !TABS.some((t) => t.page === page)))
  return (
    <div className={'app route-' + page?.replace('old-', '')}>
      {page !== 'screen' && (
        <Header page={page} user={user} permissions={permissions}
          onPassword={() => setDialog('password')} onLogout={() => setDialog('logout')} />
      )}
      {fake && page !== 'screen' && <div className="fake-mark">这一页还是假数据，正式版里看不到</div>}
      <div className="main" ref={mainRef}>
        {user.mustChangePassword ? null
          : page ? <Main key={page} page={page} params={route.params} permissions={permissions} />
            : <Empty text="还没有你能用的页面" />}
      </div>
      {user.mustChangePassword ? <ChangePassword forced onLogout={logout} />
        : dialog === 'password' && <ChangePassword onClose={() => setDialog(null)} />}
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
  return (
    <>
      {s.status === 'loading' && <Empty text="加载中…" icon="Loader" />}
      {s.status === 'error' && <ErrorBox error={{ message: s.notice }} onRetry={restore} />}
      {s.status === 'out' && <Login />}
      {s.status === 'in' && <Workspace user={s.user} permissions={s.permissions} />}
      <Toasts />
    </>
  )
}
