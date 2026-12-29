// 通行管理统一数据：当日通行记录、访客、车位占用全部由同一份记录推演，保证各处数字一致
import { rng } from './park'

const SUR =
  '张王李赵刘陈杨黄周吴徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤'
const GIV = '伟芳娜敏静丽强磊军洋勇艳杰娟涛明超秀霞平刚桂英华玉兰萍鹏辉建林波宁欣颖浩宇晨凯婷雪琳佳鑫斌峰文博瑞昊哲睿'
const DEPT = ['综合办公楼', '研发中心', '实验楼', '培训中心', '物业服务中心', '后勤保障部', '运维中心', '财务资产部']
const PROV = ['鲁A', '鲁A', '鲁A', '鲁A', '鲁A', '鲁A', '鲁B', '鲁C', '鲁G', '鲁H', '京N', '苏E']
const LET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export const P_GATES = ['主入口人行闸机', '东侧人行闸机', '北门人行闸机', '主入口人车核验通道']
export const C_GATES = { in: ['车辆入口 1#道闸', '东侧车行道闸'], out: ['车辆出口 2#道闸', '东侧车行道闸'] }
export const ZONES = ['A', 'B', 'C']
export const LANE_PLATE = '鲁A·7K2M9'
export const SPACE_N = 480
export const CHARGERS = 32 // A 区 01–32 为充电车位

export function maskName(r) {
  return SUR[Math.floor(r() * SUR.length)] + '*' + GIV[Math.floor(r() * GIV.length)]
}
export function plate(r, ev) {
  const p = PROV[Math.floor(r() * PROV.length)]
  if (ev) return p + '·' + (r() < 0.6 ? 'D' : 'F') + String(Math.floor(r() * 90000) + 10000)
  let s = ''
  for (let i = 0; i < 5; i++) s += i < 2 && r() < 0.45 ? LET[Math.floor(r() * LET.length)] : Math.floor(r() * 10)
  return p + '·' + s
}
export function isEv(pl) {
  return /·[DF]\d{5}$/.test(pl)
}
export function spaceName(i) {
  return `${ZONES[Math.floor(i / 160)]} 区 ${String((i % 160) + 1).padStart(3, '0')}`
}
export function fmt(sec) {
  sec = Math.max(0, Math.floor(sec))
  return [Math.floor(sec / 3600) % 24, Math.floor(sec / 60) % 60, sec % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
}

// 小时级通行强度（人次 / 辆次）
const PIN = [3, 2, 2, 2, 3, 6, 42, 386, 604, 212, 124, 108, 166, 214, 152, 118, 86, 58, 42, 26, 14, 8, 5, 4]
const POUT = [4, 2, 1, 1, 2, 3, 6, 12, 22, 41, 63, 186, 142, 92, 108, 116, 148, 342, 486, 162, 96, 48, 22, 10]
const CIN = [1, 0, 0, 0, 1, 2, 14, 108, 152, 46, 31, 24, 32, 37, 29, 24, 18, 12, 8, 6, 3, 2, 1, 1]
const COUT = [2, 1, 0, 0, 0, 1, 2, 6, 9, 14, 21, 36, 26, 19, 24, 31, 46, 152, 116, 32, 16, 8, 4, 2]

// 今日与历史台账共用受访岗位对应的来访单位和事由。
const VISIT_PROFILES = [
  ['赵敏', [
    ['综合能源服务中心', '节能改造方案评审', '照明节能项目验收'],
    ['物业服务项目部', '园区设施交接', '后勤服务协调'],
  ]],
  ['张伟', [
    ['电力试验中心', '变压器试验报告复核', '配电设备技术交流'],
    ['配电检修班', '配电设备巡检', '停电检修计划核对'],
  ]],
  ['李强', [
    ['暖通设备维保部', '空调机组巡检', '新风机组维保'],
    ['楼宇自控项目部', '空调群控调试', '机组运行参数核对'],
  ]],
  ['王磊', [
    ['安防系统维保部', '周界设备巡检', '监控点位复查'],
    ['园区安保服务部', '巡逻路线踏勘', '应急演练协调'],
  ]],
  ['刘洋', [
    ['门禁系统项目部', '门禁终端联调', '人行闸机维保'],
    ['停车系统服务部', '道闸设备巡检', '车位引导系统调试'],
  ]],
  ['陈刚', [
    ['消防设施检测中心', '火灾报警系统检测', '消防设施月检'],
    ['消防维保项目部', '消防设备巡检', '消防联动测试'],
  ]],
  ['孙浩', [
    ['配电自动化研究室', '配电终端技术交流', '设备测试方案评审'],
    ['继电保护试验室', '试验数据复核', '保护装置技术交流'],
  ]],
  ['高峰', [
    ['电力计量中心', '电能表检定交接', '计量数据核对'],
    ['综合能源服务中心', '用能分析交流', '储能运行方案评审'],
  ]],
  ['何静', [
    ['电力技能培训中心', '实训课程协调', '培训场地踏勘'],
    ['配电运检培训基地', '实训设备验收', '电工技能培训'],
  ]],
  ['林晨', [
    ['信息通信运维中心', '通信链路巡检', '网络设备维保'],
    ['电力信息化项目部', '平台接口联调', '系统升级评审'],
  ]],
]
function visitProfile(r) {
  // 固定单位、受访人、事由的取样顺序，避免改变已有预约及其关联的人车流水。
  const unit = r()
  const [host, visits] = VISIT_PROFILES[Math.floor(r() * VISIT_PROFILES.length)]
  const [org, ...purposes] = visits[Math.floor(unit * visits.length)]
  return { org, host, purpose: purposes[Math.floor(r() * purposes.length)] }
}

function genVisitors() {
  const r = rng(2026121401)
  const fixed = [
    {
      id: 'V1',
      name: '周敏',
      org: '综合能源服务中心',
      host: '赵敏',
      purpose: '节能改造方案评审',
      time: '14:00',
      status: '已到访',
      car: '鲁A·D3K88',
      phone: '138****6621',
    },
    {
      id: 'V2',
      name: '吴昊',
      org: '电力试验中心',
      host: '张伟',
      purpose: '配电设备技术交流',
      time: '15:00',
      status: '待审批',
      car: '',
      phone: '159****0372',
    },
    {
      id: 'V3',
      name: '钱进',
      org: '暖通设备维保部',
      host: '李强',
      purpose: '空调机组巡检',
      time: '15:30',
      status: '已审批',
      car: '粤B·7Q2T1',
      phone: '137****8845',
    },
    {
      id: 'V4',
      name: '冯雪',
      org: '物业服务项目部',
      host: '赵敏',
      purpose: '园区设施交接',
      time: '16:00',
      status: '待审批',
      car: '',
      phone: '186****2219',
    },
  ]
  const slots = [
    '08:30',
    '08:45',
    '09:00',
    '09:00',
    '09:20',
    '09:30',
    '09:40',
    '10:00',
    '10:00',
    '10:15',
    '10:30',
    '10:45',
    '11:00',
    '13:30',
    '13:30',
    '13:45',
    '14:10',
    '14:20',
    '15:00',
    '15:45',
    '16:00',
    '16:30',
    '17:00',
  ]
  const gen = slots.map((t, i) => {
    const [h, m] = t.split(':').map(Number),
      at = h * 3600 + m * 60
    const name =
      SUR[Math.floor(r() * SUR.length)] +
      GIV[Math.floor(r() * GIV.length)] +
      (r() < 0.4 ? GIV[Math.floor(r() * GIV.length)] : '')
    const car = r() < 0.45 ? plate(r, r() < 0.25) : ''
    let status
    if (at + 7200 < 14 * 3600 + 20 * 60) status = r() < 0.82 ? '已离园' : '已到访'
    else if (at <= 14 * 3600 + 25 * 60) status = r() < 0.9 ? '已到访' : '未到访'
    else status = r() < 0.55 ? '已审批' : '待审批'
    if (at < 12 * 3600 && r() < 0.06) status = '已拒绝'
    return {
      id: 'VG' + (i + 1),
      name,
      ...visitProfile(r),
      time: t,
      status,
      car,
      phone: '1' + (3 + Math.floor(r() * 6)) + Math.floor(r() * 10) + '****' + String(Math.floor(r() * 9000) + 1000),
    }
  })
  return [...fixed, ...gen].sort((a, b) => a.time.localeCompare(b.time))
}
export const VISITORS0 = genVisitors()

// —— 当日全部基础通行记录（00:00–24:00），按时间排序 ——
function genDay() {
  const r = rng(20261214)
  const rows = []
  const push = (t, o) => rows.push({ t: Math.floor(t), ...o })
  for (let h = 0; h < 24; h++) {
    const n = (v) => Math.max(0, Math.round(v * (0.9 + r() * 0.2)))
    for (let i = 0, c = n(PIN[h]); i < c; i++) push(h * 3600 + r() * 3600, { kind: 'p', dir: '入' })
    for (let i = 0, c = n(POUT[h]); i < c; i++) push(h * 3600 + r() * 3600, { kind: 'p', dir: '出' })
    for (let i = 0, c = n(CIN[h]); i < c; i++) push(h * 3600 + r() * 3600, { kind: 'c', dir: '入' })
    for (let i = 0, c = n(COUT[h]); i < c; i++) push(h * 3600 + r() * 3600, { kind: 'c', dir: '出' })
  }
  // 已到访 / 已离园访客的真实记录
  VISITORS0.forEach((v) => {
    if (!['已到访', '已离园'].includes(v.status)) return
    const [hh, mm] = v.time.split(':').map(Number),
      at = hh * 3600 + mm * 60 - 600 + Math.floor(r() * 900)
    if (v.car) push(at - 90, { kind: 'c', dir: '入', vis: v.id, plate: v.car })
    push(at, { kind: 'v', dir: '入', vis: v.id })
    if (v.status === '已离园') {
      const out = Math.min(at + 3600 + r() * 5400, 14 * 3600 + 15 * 60)
      push(out, { kind: 'v', dir: '出', vis: v.id })
      if (v.car) push(out + 120, { kind: 'c', dir: '出', vis: v.id, plate: v.car })
    }
  })
  push(14 * 3600 + 4 * 60 + 51, {
    kind: 'c',
    dir: '入',
    plate: LANE_PLATE,
    fixed: '内部车辆 · 孙浩（研发中心）',
    noSpace: true,
  })
  rows.sort((a, b) => a.t - b.t)
  // 车辆：基础仿真，确保出场车辆都是在场车辆
  const parked = []
  for (let i = 0; i < 58; i++) parked.push(plate(r, r() < 0.18))
  const NIGHT = parked.slice()
  const registered = new Map()
  rows.forEach((x, i) => {
    x.k = 'R' + i
    const y = r()
    if (x.kind === 'c') {
      x.car = true
      x.gate = C_GATES[x.dir === '入' ? 'in' : 'out'][r() < 0.78 ? 0 : 1]
      x.way = '车牌识别'
      if (x.fixed) {
        x.gate = C_GATES.in[0]
        x.who = x.fixed
        x.obj = x.plate
      } else if (x.vis) {
        const v = VISITORS0.find((q) => q.id === x.vis)
        x.who = `访客车辆 · ${v.name}（受访人 ${v.host}）`
        x.obj = x.plate
      } else if (x.dir === '入') {
        const tmp = r() < 0.12
        x.plate = plate(r, r() < 0.2)
        x.obj = x.plate
        x.who = tmp ? '临时车辆 · 已预约' : '内部车辆 · 长期授权'
        if (!tmp && y < 0.012) {
          Object.assign(x, { who: '外来车辆 · 未登记', res: '拒绝', why: '车辆未登记且无预约，已引导至访客通道登记' })
        } else {
          parked.push(x.plate)
          registered.set(x.plate, x.who)
        }
      } else {
        if (!parked.length) {
          x.dir = '入'
          x.gate = C_GATES.in[0]
          x.plate = plate(r, false)
          x.obj = x.plate
          x.who = '内部车辆 · 长期授权'
          parked.push(x.plate)
        } else {
          const j = Math.floor(r() * parked.length)
          x.plate = parked.splice(j, 1)[0]
          x.obj = x.plate
          x.who = registered.get(x.plate) || '内部车辆 · 长期授权'
        }
      }
    } else if (x.kind === 'v') {
      const v = VISITORS0.find((q) => q.id === x.vis)
      x.gate = '主入口人行闸机'
      x.way = x.dir === '入' ? '访客二维码 + 人脸' : '人脸识别'
      x.obj = '访客 ' + v.name
      x.who = `访客 · ${v.org} · 受访人 ${v.host}`
    } else {
      x.gate = P_GATES[y < 0.58 ? 0 : y < 0.84 ? 1 : 2]
      x.way = r() < 0.86 ? '人脸识别' : '工卡刷卡'
      x.obj = '员工 ' + maskName(r)
      x.who = '员工 · ' + DEPT[Math.floor(r() * DEPT.length)]
      const z = r()
      if (z < 0.018) Object.assign(x, { res: '拒绝', why: x.way === '工卡刷卡' ? '工卡未登记' : '人脸信息未登记' })
      else if (z < 0.03 && x.dir === '入') Object.assign(x, { res: '告警', why: '疑似尾随通行，待安保核查' })
    }
    if (!x.res) x.res = '通过'
    x.cls = x.res === '通过' ? 'green' : x.res === '拒绝' ? 'red' : 'orange'
  })
  return { rows, night: NIGHT }
}
export const DAY = genDay()

function hash(s) {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
function pickSpace(x, occ) {
  if (x.vis) {
    // 访客 → B 区靠近综合办公楼一侧
    for (let i = 160; i < 320; i++) if (!occ[i]) return i
  }
  if (isEv(x.plate)) for (let i = 0; i < CHARGERS; i++) if (!occ[i]) return i
  let s = hash(x.plate + x.k) % SPACE_N
  for (let n = 0; n < SPACE_N; n++) {
    const i = (s + n * 7) % SPACE_N
    if (!occ[i] && (i >= CHARGERS || isEv(x.plate))) return i
  }
  return -1
}

// —— 推演到当前时刻 ——
let memo = { key: '', v: null }
export function accessAt(extras = [], now) {
  const rows = DAY.rows
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (rows[m].t <= now) lo = m + 1
    else hi = m
  }
  const key = lo + '|' + extras.length + '|' + (extras[extras.length - 1]?.k || '')
  if (memo.key === key && memo.extras === extras) return memo.v
  const recs = rows
    .slice(0, lo)
    .concat(extras.filter((x) => x.t <= now))
    .sort((a, b) => a.t - b.t)
    .map((x) => (x.car ? { ...x } : x))
  const occ = new Array(SPACE_N).fill(null),
    where = {}
  DAY.night.forEach((p, i) => {
    const x = { plate: p, k: 'N' + i }
    const sp = pickSpace(x, occ)
    occ[sp] = { plate: p, since: -1, who: '内部车辆 · 长期授权' }
    where[p] = sp
  })
  const hin = new Array(24).fill(0),
    hout = new Array(24).fill(0)
  let pin = 0,
    pout = 0,
    cin = 0,
    cout = 0,
    alarm = 0,
    deny = 0
  for (const x of recs) {
    const h = Math.floor(x.t / 3600) % 24
    if (x.res !== '通过') {
      x.res === '告警' ? alarm++ : deny++
    }
    if (x.car) {
      delete x.space
      if (x.res !== '通过') continue
      if (x.dir === '入') {
        cin++
        if (x.noSpace) continue
        const sp = pickSpace(x, occ)
        if (sp >= 0) {
          occ[sp] = { plate: x.plate, since: x.t, who: x.who, vis: x.vis }
          where[x.plate] = sp
          x.space = sp
        }
      } else {
        cout++
        const sp = where[x.plate]
        if (sp != null) {
          x.space = sp
          occ[sp] = null
          delete where[x.plate]
        }
      }
    } else {
      if (x.res === '拒绝') continue
      if (x.dir === '入') {
        pin++
        hin[h]++
      } else {
        pout++
        hout[h]++
      }
    }
  }
  const used = occ.filter(Boolean).length
  const visIn = recs.filter((x) => x.kind === 'v' && x.res === '通过').reduce((a, x) => a + (x.dir === '入' ? 1 : -1), 0)
  const present = DAY.night.length + cin - cout
  const v = {
    recs,
    occ,
    where,
    hin,
    hout,
    pin,
    pout,
    cin,
    cout,
    alarm,
    deny,
    present,
    used,
    free: SPACE_N - used,
    people: 46 + pin - pout,
    visIn,
    total: recs.length,
  }
  memo = { key, v, extras }
  return v
}
// AI 推荐车位：B 区靠近综合办公楼一侧的前 3 个空位
export function recommend(occ) {
  const out = []
  for (let i = 160; i < 320 && out.length < 3; i++) if (!occ[i]) out.push(i)
  return out
}
export const FORECAST_OUT = POUT
export const FORECAST_IN = PIN
export const FORECAST_COUT = COUT

// —— 历史访客（近 30 日）——
let histV
export function visitorHistory() {
  if (histV) return histV
  const r = rng(77123)
  histV = []
  for (let d = 1; d <= 30; d++) {
    const dt = new Date(2026, 11, 14 - d),
      wk = dt.getDay()
    const n = wk === 0 || wk === 6 ? Math.floor(r() * 4) : 12 + Math.floor(r() * 14)
    const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    for (let i = 0; i < n; i++) {
      const at = 8 * 3600 + Math.floor(r() * 9 * 3600)
      const st = r() < 0.9 ? '已离园' : r() < 0.6 ? '未到访' : '已拒绝'
      histV.push({
        id: 'VH' + d + '-' + i,
        date: ds,
        time: fmt(at).slice(0, 5),
        name:
          SUR[Math.floor(r() * SUR.length)] +
          GIV[Math.floor(r() * GIV.length)] +
          (r() < 0.4 ? GIV[Math.floor(r() * GIV.length)] : ''),
        ...visitProfile(r),
        car: r() < 0.4 ? plate(r, r() < 0.2) : '',
        status: st,
        stay: st === '已离园' ? 40 + Math.floor(r() * 200) + ' 分钟' : '—',
      })
    }
  }
  histV.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  return histV
}
