import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { actions, demoWorkspace, energyNow, getState, toast, ui, useStore, useTick } from '../store'
import { LIMIT } from '../data/energy'
import { LANE_PLATE } from '../data/access'

const temp = 'EV-1214-031'
const lane = 'EV-1214-029'

// 将现场等待时间压缩在演示工作区，仍通过正常的事件流程生成处置和复核记录。
function closeCase(id) {
  const e = getState().events.find(item => item.id === id)
  if (!e || e.archived) return
  const heat = id === temp
  actions.notify(id)
  for (const task of e.linkage) actions.runLink(id, task.key)
  demoWorkspace.elapse(20)
  actions.dispatch(id, e.analysis.assignee)
  demoWorkspace.elapse(30)
  actions.mobile(id, 'accepted')
  demoWorkspace.elapse(heat ? 130 : 50)
  actions.mobile(id, 'arrived')
  demoWorkspace.elapse(heat ? 540 : 180)
  actions.mobile(id, 'done', e.handleResult)
  demoWorkspace.elapse(heat ? 600 : 50)
  actions.review(id, e.review)
  demoWorkspace.elapse(10)
  actions.archive(id)
}

function peakLine(s, sec) {
  const { peakTime, baseline } = energyNow(s, sec)
  return `预计 ${peakTime} 用电最多，负荷约 ${baseline.toFixed(1)} 千瓦，${baseline > LIMIT ? '超过' : '没有超过'}园区 ${LIMIT} 千瓦的上限。`
}
function planLine(s, sec) {
  const { projected } = energyNow(s, sec)
  return `空调错开启动时间，公共区域调低照明，再配合储能放电，预计能把峰值降到 ${projected.toFixed(1)} 千瓦。`
}
function LiveLine({ line }) {
  const s = useStore()
  const sec = useTick(1000)
  return line(s, sec)
}

export const SCENARIOS = [
  {
    id: 'power', name: '配电房超温处置', icon: 'Thermometer', seconds: 45,
    desc: '从高温告警查到故障原因和维修结果。',
    steps: [
      {
        module: '综合态势', route: 'home', focus: '#home-alerts',
        say: '首页把用电、设备和通行情况放在一起。看右边，1 号配电房报了高温告警。',
      },
      {
        module: '数字孪生', route: 'twin/P1/1/P1-ENV1', focus: '.fl-side .fl-detail',
        say: '在数字孪生里，红色的房间就是变压器室。室温到了 38.6 度，超过了 35 度的上限。',
      },
      {
        module: '设备运维', route: 'ops', focus: '#ops-diag',
        say: '2 号变压器的负载率到了 86%，排风机的电流却是零。值班员要去现场看看风机是不是停了。',
      },
      {
        module: '事件中心', route: 'events/' + temp, focus: '#ev-history', run: () => closeCase(temp),
        say: '现场查到排风机停了。修好后，室温降到 31.2 度。谁去处理、谁复核，都能在这里查到。',
      },
    ],
  },
  {
    id: 'lane', name: '消防通道占用', icon: 'ScanEye', seconds: 35,
    desc: '核对占道车辆，跟进挪车结果。',
    steps: [
      {
        module: '智慧安防', route: 'security', focus: '#sec-wall [data-scene="lane"]',
        say: '看左上角，蓝框标出了车辆。判断有没有占用消防通道，还要看车停在哪儿、停了多久。',
      },
      {
        module: '通行管理', route: 'access', focus: '#acc-search', view: () => ({ plate: LANE_PLATE }),
        say: '按车牌一查，就能看到车辆登记人、进园时间和占道记录，方便安保人员联系车主。',
      },
      {
        module: '事件中心', route: 'events/' + lane, focus: '#ev-history', run: () => closeCase(lane),
        say: '车主把车挪走后，安保人员通过录像确认通道已经畅通，处理结果也记下来了。',
      },
    ],
  },
  {
    id: 'energy', name: '用电高峰调节', icon: 'Zap', seconds: 30,
    desc: '对比错峰前后的预测，生成运行日报。',
    steps: [
      { module: '能源管理', route: 'energy', focus: '#en-forecast', say: peakLine },
      {
        module: '方案对比', route: 'energy', focus: '#en-strategy',
        run: () => actions.applyStrategy(), say: planLine,
      },
      {
        module: 'AI 助手', route: 'home', assistant: true, report: true,
        run: () => ui.emit('ask', '帮我整理一份今天的园区运行日报。'),
        say: '最后，请 AI 助手把今天的用电和告警处理情况整理成日报，交接班时就能直接核对。',
      },
    ],
  },
]

// 连讲只做一次工作区切换。跨场景回退也能还原当时的设备、告警、检索与用电状态。
const sequence = {
  id: 'sequence',
  steps: SCENARIOS.flatMap((scene, index) =>
    scene.steps.map(step => ({ ...step, chapter: index + 1, name: scene.name }))),
}
const totalMinutes = Math.ceil(SCENARIOS.reduce((n, scene) => n + scene.seconds, 0) / 60)

export function DemoPicker({ onClose }) {
  const dialog = useRef(null)
  useEffect(() => {
    const previous = document.activeElement
    const el = dialog.current
    el.querySelector('.scene-play').focus({ preventScroll: true })
    const key = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key !== 'Tab') return
      const buttons = el.querySelectorAll('button')
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      previous?.focus({ preventScroll: true })
    }
  }, [onClose])
  function start(scene) {
    onClose()
    ui.emit('demo:start', scene)
  }
  return (
    <>
      <div className="mask scene-mask" onClick={onClose} />
      <div ref={dialog} className="modal scene-picker" role="dialog" aria-modal="true" aria-labelledby="scene-heading">
        <div className="modal-h">
          <Icon name="Presentation" color="#008779" size={20} />
          <b id="scene-heading">演示场景</b>
          <button className="hbtn" aria-label="关闭演示场景" onClick={onClose}>
            <Icon name="X" />
          </button>
        </div>
        <div className="modal-b">
          <div className="scene-intro">
            <div>
              <b>园区运行速览</b>
              <span>依次讲解以下 {SCENARIOS.length} 个场景，共 {sequence.steps.length} 步，约 {totalMinutes} 分钟</span>
            </div>
            <button className="btn pri scene-play" onClick={() => start(sequence)}>
              <Icon name="Play" size={15} fill="currentColor" />连贯演示
            </button>
          </div>
          <div className="scene-grid">
            {SCENARIOS.map((scene, i) => (
              <button key={scene.id} className="card scenario-card" onClick={() => start(scene)}>
                <span className="row">
                  <span className="scene-icon"><Icon name={scene.icon} size={20} /></span>
                  <span className="scene-meta">{scene.steps.length} 步 · 约 {scene.seconds} 秒</span>
                  <Icon name="ArrowUpRight" size={17} />
                </span>
                <b><span>0{i + 1}</span>{scene.name}</b>
                <span className="scene-desc">{scene.desc}</span>
                <span className="scene-path">
                  {scene.steps.map((step, j) => (
                    <span key={step.module}>{j > 0 && <Icon name="ChevronRight" size={12} />}{step.module}</span>
                  ))}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="muted scene-foot">
          <span>点击卡片可单独演示。按 ← 回到上一步，按 → 继续，按 Esc 退出。</span>
          <button className="link" onClick={() => {
            ui.emit('demo:reset')
            toast('演示进度已重置，工作区记录不受影响', 'success')
          }}><Icon name="RotateCcw" size={13} />重置进度</button>
        </div>
      </div>
    </>
  )
}

function showStep(step) {
  const target = '#/' + step.route
  if (location.hash !== target) location.replace(target)
  ui.emit(step.assistant ? 'openAI' : 'closeAI')
  ui.emit(step.report ? 'report' : 'closeReport')
}

export default function DemoGuide() {
  const [pos, setPos] = useState(null)
  const current = useRef(null)
  const step = pos?.scene.steps[pos.i]

  function stop(finished = false) {
    if (!current.current) return
    const { origin, scene } = current.current
    current.current = null
    ui.emit('closeAI')
    ui.emit('closeReport')
    demoWorkspace.end(finished && scene !== sequence)
    setPos(null)
    if (location.hash !== origin) location.replace(origin)
  }

  function move(delta) {
    const old = current.current
    if (!old) return
    const i = old.i + delta
    if (i < 0) return
    if (i === old.scene.steps.length) return stop(true)
    const next = old.scene.steps[i]
    if (delta < 0) demoWorkspace.back()
    else demoWorkspace.advance(next.run, next.view)
    current.current = { ...old, i }
    setPos(current.current)
    showStep(next)
  }

  useEffect(() => {
    const start = ui.on('demo:start', (scene) => {
      if (scene === sequence) demoWorkspace.reset()
      demoWorkspace.begin(scene.id)
      current.current = { scene, i: -1, origin: location.hash || '#/home' }
      move(1)
    })
    const exit = ui.on('demo:exit', stop)
    const navigate = ui.on('demo:navigate', (view, delta) => {
      if (view && view === getState().demoView) move(delta)
    })
    const picker = ui.on('openPicker', stop)
    const reset = ui.on('demo:reset', demoWorkspace.reset)
    const handle = (e) => {
      if (!current.current || e.defaultPrevented || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        stop()
        return
      }
      if (e.target.closest?.('input,textarea,select,[contenteditable="true"]') || e.repeat) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        move(e.key === 'ArrowRight' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', handle)
    return () => {
      start()
      exit()
      navigate()
      picker()
      reset()
      demoWorkspace.end()
      demoWorkspace.reset()
      window.removeEventListener('keydown', handle)
    }
  }, [])

  useEffect(() => {
    if (!step) return
    document.body.classList.add('guiding')
    let highlight
    const timer = setTimeout(() => {
      if (!step.focus) return
      const target = document.querySelector(step.focus)
      highlight = target?.closest('.park-feed') || target
      if (highlight) {
        highlight.classList.add('hl')
        highlight.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }
    }, 220)
    return () => {
      document.body.classList.remove('guiding')
      clearTimeout(timer)
      highlight?.classList.remove('hl')
    }
  }, [step])

  if (!pos) return null
  const { scene, i } = pos
  const last = i === scene.steps.length - 1
  const changeScene = !last && step.chapter !== scene.steps[i + 1].chapter
  return (
    <div className="guide" aria-label="演示场景">
      <div className="gh">
        <Icon name="Presentation" size={16} color="#7ff0dc" />
        <b>{step.chapter ? `${step.chapter}/${SCENARIOS.length}　${step.name}` : scene.name}</b>
        <span className="guide-module">{step.module}</span>
        <span style={{ opacity: 0.8 }}>第 {i + 1}/{scene.steps.length} 步</span>
        <div className="pg">
          {scene.steps.map((_, index) => <i key={index} className={index <= i ? 'on' : ''} />)}
        </div>
        <button className="link" style={{ marginLeft: 'auto', color: '#9fd' }} onClick={() => ui.emit('openPicker')}>
          切换场景
        </button>
        <button aria-label="退出演示" className="hbtn" onClick={() => stop()}>
          <Icon name="X" />
        </button>
      </div>
      <div className="gb">
        <Icon name="Mic" size={18} color="#7ff0dc" />
        <div className="say" aria-live="polite">{typeof step.say === 'function' ? <LiveLine line={step.say} /> : step.say}</div>
        <button className="btn sm" disabled={!i} onClick={() => move(-1)}>上一步</button>
        <button className="btn pri sm" onClick={() => move(1)}>
          {last ? '完成' : changeScene ? '下个场景' : '下一步'}<Icon name={last ? 'Check' : 'ArrowRight'} size={14} />
        </button>
      </div>
    </div>
  )
}

