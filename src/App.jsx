import { useEffect, useState, useRef } from 'react'
import Icon from './components/Icon'
import { AlertStatus } from './components/AlertStatus'
import { useStore, useTick, fmtTime, ui, activeEvents, go, SIM_DATE, addLog } from './store'
import Home from './pages/Home'
import Events from './pages/Events'
import Twin from './pages/Twin'
import Energy from './pages/Energy'
import Security from './pages/Security'
import Access from './pages/Access'
import Ops from './pages/Ops'
import Mobile from './pages/Mobile'
import System from './pages/System'
import Screen from './pages/Screen'
import Assistant, { ask, ReportModal } from './components/Assistant'
import DemoGuide, { DemoPicker } from './components/DemoGuide'

const NAV = [
  ['home', '综合态势', 'LayoutDashboard'],
  ['twin', '数字孪生', 'Box'],
  ['events', '事件中心', 'Siren', 'AI'],
  ['energy', '能源管理', 'Zap'],
  ['security', '智慧安防', 'ShieldCheck'],
  ['access', '通行管理', 'Car'],
  ['ops', '设备运维', 'Wrench'],
]
const PAGES = {
  home: Home,
  twin: Twin,
  events: Events,
  energy: Energy,
  security: Security,
  access: Access,
  ops: Ops,
  mobile: Mobile,
  system: System,
  screen: Screen,
}

function useRoute() {
  const parse = () => {
    const h = location.hash.replace(/^#\/?/, '').split('/')
    return { page: PAGES[h[0]] ? h[0] : 'home', params: h.slice(1).map(decodeURIComponent) }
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
    <div className="logo" onClick={() => go('#/home')}>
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
  const s = useTick()
  return (
    <div className="clock">
      <b>{fmtTime(s)}</b>
      <div>业务日 {SIM_DATE}</div>
    </div>
  )
}

function Header({ page, onDemo, onAI, onLogout }) {
  const events = useStore((s) => s.events)
  const sys = useStore((s) => s.sys)
  const profile = sys.users?.admin
  const act = activeEvents({ events })
  const [menu, setMenu] = useState(null)
  return (
    <div className="hdr">
      <Logo />
      <nav className="nav">
        {NAV.map(([k, n, ic, ai]) => (
          <a key={k} href={'#/' + k} className={page === k ? 'on' : ''}>
            {n}
            {ai && <span className="ai">AI</span>}
          </a>
        ))}
      </nav>
      <div className="htools">
        <button className="open-park-screen" title="园区大屏" onClick={() => {
          const current = location.hash.slice(2) || 'home'
          go('#/screen/' + current)
        }}>
          <Icon name="Monitor" size={16} />
          <span>大屏</span>
        </button>
        {sys.showScenes && (
          <button className="demo-btn" title="演示场景 (Ctrl+Shift+D)" onClick={onDemo}>
            <Icon name="Presentation" size={15} />
            <span>演示场景</span>
          </button>
        )}
        {sys.showDate && (
          <span className="mockb" title="业务日期">
            {SIM_DATE}
          </span>
        )}
        <Clock />
        <div style={{ position: 'relative' }}>
          <button className="hbtn" aria-label="实时告警" onClick={() => setMenu(menu === 'bell' ? null : 'bell')}>
            <Icon name="Bell" size={19} />
            {act.length > 0 && <span className="dot">{act.length}</span>}
          </button>
          {menu === 'bell' && (
            <div className="menu" style={{ width: 300 }} onMouseLeave={() => setMenu(null)}>
              {act.slice(0, 6).map((e) => (
                <div
                  key={e.id}
                  className="mi"
                  onClick={() => {
                    go('#/events/' + e.id)
                    setMenu(null)
                  }}
                >
                  <AlertStatus e={e} />
                  <div className="grow">
                    {e.title}
                    <small>
                      {e.place} · {e.time}
                    </small>
                  </div>
                </div>
              ))}
              {!act.length && <div className="empty">暂无待处理告警</div>}
            </div>
          )}
        </div>
        <button className="hbtn" onClick={onAI} title="AI 园区助手">
          <Icon name="Sparkles" size={19} />
        </button>
        <button className="hbtn" onClick={() => go('#/system/users')} title="系统管理">
          <Icon name="Settings" size={18} />
        </button>
        <button
          className="hbtn"
          onClick={() =>
            document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
          }
          title="全屏"
        >
          <Icon name="Maximize" size={18} />
        </button>
        <div style={{ position: 'relative' }}>
          <button className="avatar" aria-label="用户菜单" onClick={() => setMenu(menu === 'user' ? null : 'user')}>
            <Icon name="User" size={18} />
          </button>
          {menu === 'user' && (
            <div className="menu" style={{ width: 240 }} onMouseLeave={() => setMenu(null)}>
              <div style={{ padding: '10px 14px 8px' }}>
                <b>{profile?.name || '系统管理员'}</b>{' '}
                <span className="muted" style={{ fontSize: 12 }}>
                  admin
                </span>
                <div className="muted" style={{ fontSize: 12 }}>
                  {profile?.dept || '信息通信部'} · 超级管理员
                </div>
              </div>
              <div className="hr" />
              <button
                className="mi scene-menu-button"
                onClick={() => {
                  setMenu(null)
                  onDemo()
                }}
              >
                <Icon name="Presentation" />
                <span>演示场景<small>快捷键 Ctrl+Shift+D</small></span>
              </button>
              <div
                className="mi"
                onClick={() => {
                  setMenu(null)
                  onLogout()
                }}
              >
                <Icon name="LogOut" />
                <div>退出登录</div>
              </div>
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
    <div className="toasts">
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

export default function App() {
  const [bar, setBar] = useState(0)
  const { page, params } = useRoute()
  const [ai, setAi] = useState(false)
  const [picker, setPicker] = useState(false)
  const inDemo = useStore((s) => !!s.inDemo)
  useEffect(
    () =>
      ui.on('openAI', (q) => {
        setAi(true)
        if (q) ask(q)
      }),
    [],
  )
  useEffect(() => ui.on('closeAI', () => setAi(false)), [])
  useEffect(() => ui.on('ask', (q) => ask(q)), [])
  useEffect(() => ui.on('openPicker', () => {
    setAi(false)
    ui.emit('closeReport')
    setPicker(true)
  }), [])
  const Page = PAGES[page]
  const mainRef = useRef(null)
  useEffect(() => {
    mainRef.current && (mainRef.current.scrollTop = 0)
    setBar((b) => b + 1)
  }, [page])
  useEffect(() => {
    const fn = (e) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault()
        ui.emit('openPicker')
      }
    }
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [])
  return (
    <div className={'app route-' + page}>
      {bar > 0 && <div className="topbar" key={bar} />}
      {page !== 'screen' && <Header
        page={page}
        onDemo={() => ui.emit('openPicker')}
        onAI={() => setAi((a) => !a)}
        onLogout={() => {
          ui.emit('demo:exit')
          ui.emit('demo:reset')
          addLog('用户 admin 退出登录', '系统')
          sessionStorage.removeItem('park-tab-v1')
          location.reload()
        }}
      />}
      <div className="main" ref={mainRef}>
        <Page params={params} key={page + (inDemo ? '-demo' : '')} />
      </div>
      {ai && <Assistant onClose={() => setAi(false)} />}
      {picker && <DemoPicker onClose={() => setPicker(false)} />}
      <DemoGuide />
      <ReportModal />
      <Toasts key={String(inDemo)} />
    </div>
  )
}
