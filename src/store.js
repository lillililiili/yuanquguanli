import { useSyncExternalStore, useEffect, useState } from 'react'
import { seedEvents, makeScenarioEvent, SCENARIO_EVENTS, STEPS, addSec } from './data/events'
import { STAFF } from './data/park'
import { VISITORS0, accessAt, spaceName } from './data/access'
import { passageRecord } from './data/visits'
import { currentDevices } from './data/history'
import { energyReading } from './data/energy'
export { loadProfile } from './data/energy'
export { PARK_NAME } from './data/park'

const KEY = 'smartpark-demo-v4'
const BACKUP_KEY = KEY + ':business-backup'
const BASE_SEC = 14 * 3600 + 30 * 60 // 模拟时间起点 2026-12-14 14:30:00

// ———————— 模拟时钟 ————————
let t0 = Date.now()
let offset = 0
// 同一业务日的数据按时序推进，不能用次日的 00:00 覆盖当日的操作时间。
export function simSec() {
  return Math.min(86399, BASE_SEC + offset + Math.max(0, Math.floor((Date.now() - t0) / 1000)))
}
export function fmtTime(sec = simSec(), withSec = true) {
  const h = Math.floor(sec / 3600) % 24,
    m = Math.floor(sec / 60) % 60,
    s = sec % 60
  return [h, m, ...(withSec ? [s] : [])].map((v) => String(v).padStart(2, '0')).join(':')
}
export const SIM_DATE = '2026-12-14'

function fresh() {
  return {
    schema: 6,
    events: seedEvents(),
    maintenanceOrders: {}, // 设备台账新建的工单与计划工单的进度，随演示数据一同重置
    energy: { strategy: false, strategyAt: null, savedKwh: 318, acPolicy: false },
    ctl: {}, // 设备控制参数 {id: {on, set, dim, mode}}
    algos: {},
    devices: {}, // 设备状态覆盖 {id: 'alarm'|'offline'|'normal'|'fault'}
    visitors: VISITORS0.map((v) => ({ ...v })),
    access: { extras: [] },
    sys: {
      showDate: false,
      showScenes: true,
      refresh: 5,
      push: { app: true, sms: true, screen: true, voice: false },
      roles: null,
      users: {},
    },
    logs: [], // 联动日志
    chat: [],
    scenarios: {},
    lastKpiBump: 0,
  }
}

// 仅更新能确定为原始预约的单位和事由，不改审批进度、自建预约和通行时间。
function migrateVisitorProfiles(data) {
  const initial = new Map(VISITORS0.map((v) => [v.id, v]))
  const changes = new Map()
  data.visitors = data.visitors.map((v) => {
    const next = initial.get(v.id)
    if (!next || next.name !== v.name || next.car !== v.car || next.time !== v.time) return v
    if (v.org !== next.org) changes.set(v.id, { name: v.name, previous: v.org, org: next.org })
    return { ...v, org: next.org, purpose: next.purpose }
  })
  if (!changes.size) return
  if (data.access?.extras) {
    data.access.extras = data.access.extras.map((row) => {
      const change = changes.get(row.vis)
      if (!change || row.car) return row
      const prefix = `访客 · ${change.previous} · `
      if (!row.who?.startsWith(prefix)) return row
      return { ...row, who: `访客 · ${change.org} · ` + row.who.slice(prefix.length) }
    })
  }
  data.logs = data.logs.map((entry) => {
    if (entry.sys !== '访客管理') return entry
    for (const { name, previous, org } of changes.values()) {
      const prefix = `访客 ${name}（${previous}）状态更新：`
      if (entry.text?.startsWith(prefix))
        return { ...entry, text: `访客 ${name}（${org}）状态更新：` + entry.text.slice(prefix.length) }
    }
    return entry
  })
}

// 旧工作区只升级平台提供的描述与口径。独立保留账号、手填内容和工单办理进度。
function loadWorkspace() {
  const base = fresh()
  try {
    const raw = localStorage.getItem(KEY)
    const saved = JSON.parse(raw)
    if (!saved) return base
    const data = { ...base, ...saved, sys: { ...base.sys, ...saved.sys }, energy: { ...base.energy, ...saved.energy } }
    if (saved.sys) {
      data.sys.showDate = saved.sys.showDate ?? saved.sys.showMock ?? false
      delete data.sys.showGuide
      delete data.sys.showMock
      delete data.sys.showDemo
    }
    // 只刷新旧版的平台预置任务文案，保留办理结果和手填内容。
    for (const event of data.events) {
      for (const item of event.linkage || []) {
        if (item.key !== 'video') continue
        if (item.label === '查看配电房录像') {
          item.label = '查看配电房仪表抓拍'
          item.result = '已查看 CAM-P1-01 仪表抓拍'
        } else if (item.label === '查看 4F 走廊录像') {
          item.label = '查看楼层点位参考影像'
          item.result = '已打开 CAM-B3-41 参考影像'
        }
      }
    }
    const version = Number(saved.schema) || 0
    if (version < base.schema) {
      migrateVisitorProfiles(data)
      const templates = new Map(base.events.map((e) => [e.id, e]))
      const clean = (t) => {
        if (version >= 5) return t
        return (t || '')
          .replaceAll('恒源示范园区', '恒源园区')
          .replace(/已通过 APP、短信、大屏推送至值班人员及责任部门/g, '已登记预警对象和渠道')
          .replace(/已打开 CAM-P1-01 实拍示例.*/g, '已查看 CAM-P1-01 点位资料')
          .replace(/已调取实拍示例.*/g, '已查看点位资料')
          .replace(/模拟切换预置位/g, '调整画面预置位')
          .replace(/“演示数据”标识/g, '业务日期标识')
          .replace(/已重置 (.+) 的密码，临时密码已短信发送至.*/, '历史账号管理记录 · $1')
          .replace(/模拟现场反馈/g, '现场反馈')
          .replace(/模拟接单/g, '接单登记')
          .replace(/已发送挪车短信.*/, '已记录挪车提醒')
          .replace(/已短信发送至/g, '申请登记至')
      }
      data.events = data.events.map((e) => {
        const key = Object.keys(SCENARIO_EVENTS).find((k) => SCENARIO_EVENTS[k].id === e.id)
        const t = templates.get(e.id) || (key && makeScenarioEvent(key, e.time))
        if (!t) return e
        if (t.archived) return { ...e, ...t }
        // AHU-3 原本误绑在 301 室的空调末端。只迁移关联告警，不改手动控制参数。
        if (key === 'ahu' && e.loc?.dev === 'B2-F3-AC1' && t.loc.dev === 'AHU-3' && data.devices[e.loc.dev]) {
          data.devices[t.loc.dev] ??= data.devices[e.loc.dev]
          delete data.devices[e.loc.dev]
        }
        const planned = key === 'fence' || key === 'fire'
        const title = planned ? '预案推演 · ' + t.title : t.title
        const history = (e.timeline || t.timeline).map((entry, i) => {
          if (planned && entry.step === 0) return { ...entry, actor: '值班调度', text: title }
          if (entry.step === 6 && entry.text === '归档：' + e.knowledge) return { ...entry, text: '归档：' + t.knowledge }
          if (t.timeline[i]?.step === entry.step && t.timeline[i].time === entry.time) return { ...entry, ...t.timeline[i] }
          return { ...entry, text: clean(entry.text) }
        })
        return {
          ...t,
          ...e,
          title,
          place: t.place,
          loc: t.loc,
          relDevs: t.relDevs,
          knowledge: t.knowledge,
          effect: t.effect,
          source: planned
            ? { ...t.source, mode: '预案推演', model: '预案管理', conf: null }
            : t.source,
          metric: t.metric,
          linkage: t.linkage,
          analysis: t.analysis,
          timeline: history,
          handleResult: e.step >= 4 ? e.handleResult ?? t.handleResult : t.handleResult,
          review: e.step >= 5 ? e.review ?? t.review : t.review,
        }
      })
      if (version < 5) {
        data.logs = data.logs.map((l) => ({ ...l, text: clean(l.text) }))
        data.chat = data.chat.map((m) =>
          m.role !== 'ai'
            ? m
            : {
                ...m,
                text: clean(m.text).replace(
                  /基于试点园区 3 个月试运行数据（模拟测算）.*/g,
                  '请重新查询本期已归档事件以获取最新统计。',
                ),
              },
        )
        if (data.energy.strategy && Number.isFinite(saved.energy?.savedKwh))
          data.energy.savedKwh = Math.max(0, data.energy.savedKwh - 186)
      }
      data.schema = base.schema
      // 已登录会话不一定再次触发登录写入。其他标签有新内容时，不覆盖其更新。
      try {
        if (localStorage.getItem(KEY) === raw) localStorage.setItem(KEY, JSON.stringify(data))
      } catch {
        // 保存失败仍使用已迁移的内存数据，下次业务操作由 persist 重试并提示。
      }
    }
    return data
  } catch {
    return base
  }
}
let state = loadWorkspace()
offset = Math.max(0, Math.min(86399 - BASE_SEC, Number(state.offset) || 0))
const listeners = new Set()

// 只有常规工作区能写入存储。场景复用同一套业务动作，数据、时钟和回退历史只在本页内存中生效。
let workspace = null
let completed = null
let replaying = false
const checkpoint = () => ({ state: structuredClone(state), offset: simSec() - BASE_SEC })
function loadScene(snapshot) {
  state = snapshot.state
  offset = snapshot.offset
  t0 = Date.now()
}
export const demoWorkspace = {
  begin(id) {
    if (workspace) return
    workspace = { state, offset, t0, id, before: [] }
    // 不同场景可接续讲解，重复选择同一个场景从初始状态开始。
    const reuse = completed && !completed.ids.includes(id)
    workspace.ids = reuse ? completed.ids : []
    loadScene(reuse ? structuredClone(completed.snapshot) : { state: { ...fresh(), inDemo: true }, offset: 0 })
  },
  elapse(seconds) {
    if (workspace && replaying && Number.isInteger(seconds) && seconds > 0) offset += seconds
  },
  advance(run, view) {
    if (!workspace) return
    workspace.before.push(checkpoint())
    replaying = true
    try {
      run?.()
      // 弹窗、检索条件等跟随步骤快照回退，不写入常规工作区。
      state.demoView = view?.() ?? null
    } finally {
      replaying = false
      emit()
    }
  },
  back() {
    if (!workspace || workspace.before.length < 2) return
    loadScene(workspace.before.pop())
    emit()
  },
  end(finished = false) {
    if (!workspace) return
    if (finished) completed = { snapshot: checkpoint(), ids: [...workspace.ids, workspace.id] }
    state = workspace.state
    offset = workspace.offset
    t0 = workspace.t0
    workspace = null
    listeners.forEach((l) => l())
  },
  reset() {
    completed = null
  },
}

function persist() {
  if (workspace) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...state, offset: simSec() - BASE_SEC }))
  } catch {
    toast('当前浏览器可用空间不足，本次修改仅保留在当前页面。请及时导出记录。', 'info')
  }
}
window.addEventListener('pagehide', () => {
  if (workspace) return
  // 其他标签已提交的操作优先，浏览器退场时只保存进度时间。
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    if (saved && saved.schema === state.schema && saved.restoredAt === state.restoredAt && saved.offset < simSec() - BASE_SEC) {
      localStorage.setItem(KEY, JSON.stringify({ ...saved, offset: simSec() - BASE_SEC }))
    }
  } catch {}
})
function emit() {
  if (replaying) return
  state = { ...state }
  persist()
  listeners.forEach((l) => l())
}
export function getState() {
  return state
}
export function useStore(sel = (s) => s) {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => sel(state),
  )
}
// 每秒刷新的 hook
export function useTick(ms = 1000) {
  const refresh = useStore((s) => s.sys.refresh)
  if (ms >= 5000) ms = (refresh || 5) * 1000
  const [, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms)
    return () => clearInterval(t)
  }, [ms])
  return simSec()
}

// ———————— UI 总线（跨组件命令：打开事件、打开助手、高亮等） ————————
const bus = new Map()
export const ui = {
  on(name, fn) {
    if (!bus.has(name)) bus.set(name, new Set())
    bus.get(name).add(fn)
    return () => bus.get(name).delete(fn)
  },
  emit(name, ...args) {
    ;(bus.get(name) || []).forEach((fn) => fn(...args))
  },
}
export function toast(text, type = 'info') {
  if (replaying) return
  ui.emit('toast', { text, type, id: Math.random() })
}
export function go(hash) {
  if (location.hash !== hash) location.hash = hash
}

// ———————— 动作 ————————
function upd(id, fn) {
  state.events = state.events.map((e) => (e.id === id ? fn({ ...e }) : e))
}
function log(text, sys = '平台', user) {
  state.logs = [
    { time: fmtTime(), text, sys, user: user || (sys === 'AI' || /AI|算法/.test(sys) ? '系统（AI）' : '管理员 admin') },
    ...state.logs,
  ].slice(0, 300)
}
export function addLog(text, sys, user) {
  log(text, sys, user)
  emit()
}

// 工作区与演示共用同一通行处理逻辑。每次只接收一条人行或车行记录。
function applyPassage(id, input, manual) {
  const visitor = state.visitors.find(v => v.id === id)
  const now = simSec()
  const extras = state.access.extras
  const result = passageRecord(visitor, accessAt(extras, now), input, now, manual)
  if (result.error) return result
  const { row, status } = result
  const next = [...extras, row]
  const saved = accessAt(next, now).recs.find(r => r.k === row.k)
  state.access = { ...state.access, extras: next }
  if (!row.car) state.visitors = state.visitors.map(v => v.id === id ? { ...v, status } : v)
  const change = row.car
    ? saved.space != null ? `，${row.dir === '入' ? '分配' : '释放'}车位 ${spaceName(saved.space)}` : ''
    : row.dir === '出' ? '，本次访客临时通行权限已回收' : ''
  const note = manual ? '，异常原因：' + row.reason : ''
  log(`${visitor.name} · ${input.type}${row.car ? ' ' + row.plate : ''} · ${row.gate} · ${row.way}${change}${note}`,
    '访客管理', manual ? row.operator : '系统（自动识别）')
  emit()
  return { row: saved, status }
}

// 只备份本机业务进度。账号、系统偏好及独立保存的模型配置不随业务数据回退。
export function businessBackup() {
  try {
    const snapshot = JSON.parse(localStorage.getItem(BACKUP_KEY))
    if (snapshot?.data?.schema !== state.schema || !Array.isArray(snapshot.data.events) ||
        !snapshot.data.energy || !Number.isInteger(snapshot.data.offset)) return null
    return snapshot
  } catch {
    return null
  }
}

function replaceBusiness(data) {
  const next = { ...data, sys: state.sys, restoredAt: Date.now(), offset: data.offset || 0 }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    toast('本机保存失败，当前业务记录未更改。', 'info')
    return false
  }
  state = next
  offset = next.offset
  t0 = Date.now()
  demoWorkspace.reset()
  listeners.forEach(l => l())
  return true
}

export const actions = {
  createMaintenance(device) {
    const orders = state.maintenanceOrders
    const current = Object.values(orders).find((o) => o.deviceId === device.id && !o.done)
    if (current) {
      toast('该设备已有在办工单，已打开详情')
      return current.id
    }
    const serial = Object.values(orders).filter((o) => o.deviceId).length + 1
    const id = 'WO-' + SIM_DATE.slice(5).replace('-', '') + '-M' + String(serial).padStart(3, '0')
    const assignee = ['FCU', 'AHU', 'FAN'].includes(device.code) ? 'u2' : 'u1'
    const order = {
      id,
      assignee,
      cat: '设备',
      type: '计划保养',
      title: device.name + '维保',
      deviceId: device.id,
      ...(device.inspection && { inspection: device.inspection }),
      place: [device.building, device.floor === '—' ? null : device.floor].filter(Boolean).join(' · '),
      created: SIM_DATE + ' ' + fmtTime(),
      status: '待接单',
    }
    state.maintenanceOrders = { ...orders, [id]: order }
    log(`从设备台账创建维保工单 ${id}，设备 ${device.id}`, '设备运维')
    emit()
    toast(`已创建 ${id}，派至运维一班`, 'success')
    return id
  },
  updateMaintenance(order, action, feedback = '') {
    const current = state.maintenanceOrders[order.id] || order
    if (!['待接单', '处理中'].includes(current.status)) return
    const now = SIM_DATE + ' ' + fmtTime()
    const updated = { ...current }
    let message
    if (action === 'remind') {
      updated.reminded = now
      message = '已登记催办，责任人 ' + STAFF.find((p) => p.id === current.assignee)?.name
    } else if (action === 'accept' && current.status === '待接单') {
      updated.status = '处理中'
      updated.accepted = now
      message = '已接单'
    } else if (action === 'finish' && current.status === '处理中') {
      updated.status = '已完成'
      updated.done = now
      if (feedback.trim()) updated.feedback = feedback.trim()
      const [hours, minutes, seconds = 0] = current.created.slice(11).split(':').map(Number)
      updated.minutes = Math.max(0, Math.round((simSec() - hours * 3600 - minutes * 60 - seconds) / 60))
      message = '已完成维保'
    } else return
    state.maintenanceOrders = { ...state.maintenanceOrders, [order.id]: updated }
    log(`${order.id} ${message}`, '设备运维')
    emit()
    toast(message, 'success')
  },
  backupBusiness() {
    if (workspace) return false
    const { sys, ...data } = state
    data.offset = simSec() - BASE_SEC
    try {
      const serialized = JSON.stringify({ savedAt: Date.now(), data })
      localStorage.setItem(BACKUP_KEY, serialized)
      if (localStorage.getItem(BACKUP_KEY) === serialized && businessBackup()) {
        toast('本机业务备份已保存并校验', 'success')
        return true
      }
    } catch {}
    toast('备份失败，请检查本机浏览器的可用空间。', 'info')
    return false
  },
  reset(useBackup = false) {
    if (workspace) {
      toast('请先退出演示场景，再还原业务快照。')
      return false
    }
    const next = useBackup ? businessBackup()?.data : fresh()
    if (!next) {
      toast('没有可用的本机备份，当前记录未更改。', 'info')
      return false
    }
    if (!replaceBusiness(next)) return false
    toast(useBackup ? '已恢复本机备份' : '已还原业务快照', 'success')
    return true
  },
  advance(id, text, actor = '平台') {
    upd(id, (e) => {
      if (e.step >= 6) return e
      e.step += 1
      e.timeline = [...e.timeline, { step: e.step, time: fmtTime(), actor, text: text || STEPS[e.step] }]
      if (e.step === 6) {
        e.archived = true
        e.closedAt = fmtTime()
        {
          const [h, m, x] = e.time.split(':').map(Number)
          e.minutes = Math.max(1, Math.round((simSec() - (h * 3600 + m * 60 + x)) / 60))
        }
        if (e.effect?.savedKwh) state.energy = { ...state.energy, savedKwh: state.energy.savedKwh + e.effect.savedKwh }
        if (e.loc?.dev) state.devices = { ...state.devices, [e.loc.dev]: 'normal' }
      }
      return e
    })
    emit()
  },
  analyze(id) {
    const e = state.events.find((x) => x.id === id)
    if (!e || e.step >= 1) return
    actions.advance(id, `完成多源研判，风险等级：${e.analysis.risk.level}（${e.analysis.risk.score} 分）`, 'AI')
  },
  runLink(id, key) {
    const e = state.events.find((x) => x.id === id)
    if (!e) return
    const l = e.linkage?.find((x) => x.key === key)
    if (!l || e.archived || e.linkDone?.[key]) return
    upd(id, (x) => ({ ...x, linkDone: { ...x.linkDone, [key]: fmtTime() } }))
    log(`${e.title}｜${l.label}：${l.result}`, l.sys)
    emit()
    toast(`${l.sys}：${l.result}`, 'success')
  },
  notify(id) {
    const e = state.events.find((x) => x.id === id)
    if (!e || e.step >= 2) return
    if (e.step < 1) actions.analyze(id)
    const lv = e.level === '紧急' ? '一级' : e.level === '重要' ? '二级' : '三级'
    const channels = Object.entries({ app: 'APP 推送', sms: '短信', screen: '大屏弹窗', voice: '语音外呼' })
      .filter(([key]) => state.sys.push[key] && (key !== 'voice' || e.level === '紧急'))
      .map(([, name]) => name)
    const text = channels.length ? '，拟用渠道为' + channels.join('、') : '，站内登记'
    actions.advance(id, `已登记${lv}预警${text}，待值班人员复核`, '值班调度')
  },
  dispatch(id, uid) {
    const u = STAFF.find((s) => s.id === uid)
    const e = state.events.find((x) => x.id === id)
    if (!u || !e || e.step >= 3) return
    if (e.step < 2) actions.notify(id)
    upd(id, (x) => ({ ...x, assignee: uid, mobile: 'assigned' }))
    actions.advance(id, `派单至 ${u.name}（${u.role}），要求 ${e.level === '紧急' ? 15 : 30} 分钟内到场`, '值班调度')
  },
  mobile(id, stage, feedback = '', photo = '') {
    // assigned -> accepted -> arrived -> done
    const e = state.events.find((x) => x.id === id)
    if (!e) return
    const u = STAFF.find((s) => s.id === e.assignee) || { name: '处置人' }
    if (e.step !== 3 || e.archived || stage === e.mobile) return
    if (stage === 'done' && (feedback.trim() || photo)) {
      upd(id, (x) => ({
        ...x,
        handleResult: feedback.trim() || x.handleResult,
        feedbackPhoto: photo || x.feedbackPhoto,
      }))
    }
    upd(id, (x) => ({
      ...x,
      mobile: stage,
      timeline:
        stage === 'done'
          ? x.timeline
          : [
              ...x.timeline,
              {
                step: 4,
                time: fmtTime(),
                actor: u.name,
                text: stage === 'accepted' ? '已接单，正在前往' : '已到达现场，开始处置',
                sub: true,
              },
            ],
    }))
    if (stage === 'done') actions.advance(id, `提交处置结果：${feedback.trim() || e.handleResult}`, u.name)
    else emit()
  },
  review(id, review = '') {
    const e = state.events.find((x) => x.id === id)
    if (!e || e.step !== 4) return
    const note = review.trim() || e.review
    if (review.trim()) upd(id, (x) => ({ ...x, review: note }))
    actions.advance(id, `复核通过：${note}`, '值班复核')
  },
  archive(id) {
    const e = state.events.find((x) => x.id === id)
    if (!e || e.step !== 5) return
    actions.advance(id, `归档：${e.knowledge}`, '系统')
    toast(`事件 ${e.title} 已闭环归档`, 'success')
  },
  inject(key) {
    const exists = state.events.find((e) => e.id === SCENARIO_EVENTS[key]?.id)
    if (exists) return exists.id
    const ev = makeScenarioEvent(key, fmtTime())
    const planned = key === 'fence' || key === 'fire'
    if (planned) {
      ev.source = { ...ev.source, mode: '预案推演', model: '预案管理', conf: null }
      ev.title = '预案推演 · ' + ev.title
      ev.timeline = [{ step: 0, time: ev.time, actor: '值班调度', text: ev.title }]
    }
    state.events = [ev, ...state.events]
    if (ev.loc?.dev) state.devices = { ...state.devices, [ev.loc.dev]: 'alarm' }
    log(`${ev.title}（${ev.place}）`, planned ? '预案管理' : '设备运维')
    emit()
    toast(`${ev.title} · ${ev.place}`, planned ? 'info' : 'alarm')
    return ev.id
  },
  applyStrategy() {
    if (state.energy.strategy) return
    state.energy = { ...state.energy, strategy: true, strategyAt: fmtTime() }
    log('采纳低碳优化方案：空调预热错峰 + 公共区照明调光 + 储能放电削峰', '能源管理')
    emit()
    toast('已采纳低碳策略，负荷预测已更新', 'success')
  },
  visitor(id, status) {
    const v = state.visitors.find(x => x.id === id)
    if (v?.status !== '待审批' || !['已审批', '已拒绝'].includes(status)) return false
    state.visitors = state.visitors.map(x => x.id === id ? { ...x, status } : x)
    log(`访客 ${v.name}（${v.org}）${status}${status === '已审批' ? '，本次访问的临时通行权限已生效' : ''}`, '访客管理')
    emit()
    return true
  },
  recognizePassage(id, event) {
    return applyPassage(id, event, false)
  },
  supplementPassage(id, form) {
    return applyPassage(id, form, true)
  },
  addVisitor(v) {
    state.visitors = [...state.visitors, { ...v, id: 'V' + Date.now() }].sort((a, b) => a.time.localeCompare(b.time))
    log(`新增访客预约：${v.name}（${v.org}），受访人 ${v.host}`, '访客管理')
    emit()
  },
  sys(patch, text) {
    state.sys = { ...state.sys, ...patch }
    if (text) {
      log(text, '系统管理')
      toast(text, 'success')
    }
    emit()
  },
  chatPush(msg) {
    state.chat = [...state.chat, msg]
    emit()
  },
  chatUpdate(id, patch) {
    state.chat = state.chat.map((m) => (m.id === id ? { ...m, ...patch } : m))
    emit()
  },
  chatClear() {
    state.chat = []
    emit()
  },
  ctl(id, patch, text, sys = '设备控制') {
    state.ctl = { ...state.ctl, [id]: { ...(state.ctl?.[id] || {}), ...patch } }
    if (text) {
      log(text, sys)
      toast(text, 'success')
    }
    emit()
  },
  algo(name, on) {
    state.algos = { ...state.algos, [name]: on }
    log(`算法「${name}」已${on ? '启用' : '停用'}`, 'AI 算法仓')
    emit()
    toast(`算法「${name}」已${on ? '启用' : '停用'}`, 'success')
  },
  setDevice(id, st) {
    state.devices = { ...state.devices, [id]: st }
    emit()
  },
}

// ———————— 派生数据 ————————
export function activeEvents(s = state) {
  return s.events.filter((e) => !e.archived)
}
export function devStatus(id, def = 'normal', s = state) {
  if (s.devices[id]) return s.devices[id]
  const e = s.events.find((x) => !x.archived && (x.loc?.dev === id || x.relDevs?.includes(id)))
  if (e) return e.level === '一般' ? 'warn' : 'alarm'
  return def
}

export function energyNow(s = state, sec = simSec()) {
  return energyReading(s, sec)
}
let inventory
function deviceCounts(s) {
  if (inventory?.events !== s.events || inventory.devices !== s.devices || inventory.orders !== s.maintenanceOrders) {
    const rows = currentDevices(s)
    inventory = {
      events: s.events,
      devices: s.devices,
      orders: s.maintenanceOrders,
      total: rows.length,
      offline: rows.filter((d) => d.status === '离线').length,
    }
  }
  return inventory
}
export function kpis(s = state, sec = simSec()) {
  const en = energyNow(s, sec)
  const act = activeEvents(s)
  const arch = s.events.filter((e) => e.archived)
  const { offline, total: devices } = deviceCounts(s)
  const ac = accessAt(s.access?.extras || [], sec)
  const avg = arch.length ? arch.reduce((a, e) => a + (e.minutes || 20), 0) / arch.length : 0
  return {
    ...en,
    people: ac.people,
    visIn: ac.visIn,
    pin: ac.pin,
    cin: ac.cin,
    cout: ac.cout,
    visitors: s.visitors.filter((v) => v.status === '已到访' || v.status === '已离园').length,
    cars: ac.present,
    parked: ac.used,
    unparked: Math.max(0, ac.present - ac.used),
    free: ac.free,
    devices,
    offline,
    online: (((devices - offline) / Math.max(1, devices)) * 100).toFixed(2),
    active: act.length,
    urgent: act.filter((e) => e.step < 4 && e.level === '紧急').length,
    closed: arch.length,
    avgClose: Math.round(avg),
    aiFound: s.events.filter(
      (e) => e.source.mode !== '预案推演' && /AI|DAST|模型|识别|诊断/.test(e.source.model + e.source.mode),
    ).length,
    total: s.events.length,
  }
}
export { STEPS, addSec }
// 建筑级分摊：在楼人数、实时负荷、今日电量之和与园区总量一致
import { BUILDINGS as _B, rng as _rng } from './data/park'
const _W = Object.fromEntries(
  _B.map((b) => {
    const r = _rng(b.id)
    return [b.id, b.type === 'power' ? 0.012 : b.type === 'storage' ? 0.004 : b.area * (0.012 + r() * 0.01)]
  }),
)
const _WS = Object.values(_W).reduce((a, v) => a + v, 0) - _W.P1 - _W.E1
const _PS = _B.reduce((a, b) => a + b.people, 0)
export function bld(id, s = state, sec = simSec()) {
  const k = kpis(s, sec),
    b = _B.find((x) => x.id === id)
  const share = id === 'P1' ? 0.009 : id === 'E1' ? 0.003 : (_W[id] / _WS) * 0.988
  // 按累计份额取整，楼宇合计与首页数值保持一致。
  const prior = _B.slice(0, _B.indexOf(b))
  const prevEnergy = prior.reduce(
    (sum, x) => sum + (x.id === 'P1' ? 0.009 : x.id === 'E1' ? 0.003 : (_W[x.id] / _WS) * 0.988),
    0,
  )
  const prevPeople = prior.reduce((sum, x) => sum + x.people, 0) / _PS
  const split = (total, before, ratio, scale = 1) =>
    (Math.round(total * (before + ratio) * scale) - Math.round(total * before * scale)) / scale
  return {
    people: split(k.people, prevPeople, b.people / _PS),
    kw: split(k.load, prevEnergy, share, 10),
    kwh: split(k.kwh, prevEnergy, share),
  }
}
