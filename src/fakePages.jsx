// 还没接后端的页面，数据都是假的。只在本机开发时加载，正式打包不包含。页面做好后，这里的旧页面仍可用 #/old-页面名 打开对照，整页做完再删。
import { useEffect, useState } from 'react'
import { ui } from './bus'
import { Empty } from './components/base'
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
import DemoGuide, { DemoPicker } from './components/DemoGuide'
import Assistant, { ask, ReportModal } from './components/Assistant'

const Power = () => <Empty text="供配电页还没做" />
const PAGES = {
  home: Home, twin: Twin, events: Events, energy: Energy, power: Power, security: Security,
  access: Access, ops: Ops, mobile: Mobile, system: System, screen: Screen,
}

export default function FakePage({ page, params }) {
  const Page = PAGES[page]
  const [ai, setAi] = useState(false)
  const [picker, setPicker] = useState(false)
  useEffect(() => ui.on('openAI', (q) => {
    setAi(true)
    if (q) ask(q)
  }), [])
  useEffect(() => ui.on('closeAI', () => setAi(false)), [])
  useEffect(() => ui.on('ask', (q) => ask(q)), [])
  useEffect(() => ui.on('openPicker', () => setPicker(true)), [])
  return (
    <>
      <Page params={params} />
      {ai && <Assistant onClose={() => setAi(false)} />}
      {picker && <DemoPicker onClose={() => setPicker(false)} />}
      <DemoGuide />
      <ReportModal />
    </>
  )
}
