// 设备模拟器：扮演所有网关，按开发库里登记的测点发数、收指令、回执。只用于开发和测试。
// 用法见 README.md
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import mqtt from 'mqtt'
import { dayPassages, electric, initialDevice, midnight, noise, Storage, valueOf, warm } from './model.mjs'

const MIN = 60_000
const CHUNK = 400
const SNAPSHOT = readFileSync(new URL('./snapshot.jpg', import.meta.url)).toString('base64') // 画出来的，不是真监控
const QUARTER = 15 * MIN
const DAY = 24 * 60 * MIN

function rows(database, text) {
  const out = execFileSync(
    'docker',
    ['compose', '-f', 'deploy/compose.yml', 'exec', '-T', 'postgres', 'psql', '-U', 'park', '-d', database, '-v', 'ON_ERROR_STOP=1', '-qtAc', `SELECT coalesce(json_agg(x), '[]') FROM (${text}) x`],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  return JSON.parse(out)
}

const iso = (t) => new Date(t).toISOString()
const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)

/**
 * @param history 启动时补发过去几小时的数据
 * @param models 扮演算法服务，每 10 分钟报一次负荷预测、离园预测和重点设备的健康度，超上限再报一个削峰方案
 * @param passages 登记过的人和车按每天的点过闸，今天的从零点补起；每半分钟造一条识别结果
 * @returns 可以在测试里直接控制的对象，方法和网页接口一样
 */
export async function startSimulator({ url = 'mqtt://127.0.0.1:1883', prefix = 'park', database = 'park', port = 8090, history = 0, passages = false, models = false, log = () => {} } = {}) {
  const points = rows(database, `SELECT g.code AS gateway, p.source_address AS address, p.code, d.point_code, d.category
    FROM device_points p JOIN devices d ON d.id = p.device_id JOIN gateways g ON g.id = p.gateway_id
    WHERE p.deleted_at IS NULL AND d.deleted_at IS NULL AND g.deleted_at IS NULL AND p.source_address IS NOT NULL ORDER BY p.id`)
  const gateways = rows(database, 'SELECT code FROM gateways WHERE deleted_at IS NULL').map((g) => g.code)
  const devices = new Map()
  for (const p of points) if (!devices.has(p.point_code)) devices.set(p.point_code, initialDevice(p))
  const gates = passages ? rows(database, 'SELECT code, name, type FROM gates WHERE deleted_at IS NULL ORDER BY id') : []
  const people = passages ? rows(database, `SELECT DISTINCT ON (p.id) p.person_no, v.plate_no FROM people p
    LEFT JOIN vehicles v ON v.person_id = p.id AND v.deleted_at IS NULL WHERE p.deleted_at IS NULL ORDER BY p.id, v.id`) : []
  const storage = new Storage()
  const fixed = new Map() // 测点地址 -> 固定值，用来造异常
  const silent = new Set() // 不上报的设备
  const down = new Map() // 断网的网关 -> 攒着没发的消息
  let ackMode = 'ok' // ok 执行；fail 拒绝；silent 不回应

  // 每个网关一个连接，和真的一样
  const clients = {}
  await Promise.all(gateways.map(async (code) => {
    const c = await mqtt.connectAsync(url, {
      protocolVersion: 5, clientId: `${prefix}-sim-${code}`, username: code, password: 'Park-dev-gateway',
      reconnectOnConnackError: true, // 平台重启时登录会先被拒绝，也要接着重试
    })
    let up = true
    c.on('error', () => {}) // 断线的报错，不接住程序会退出
    c.on('close', () => { if (up && !c.disconnecting) log(`${code} 断开，正在重连`); up = false })
    c.on('connect', () => { if (!up) log(`${code} 又连上了`); up = true })
    c.on('message', (_, body) => onCommand(code, JSON.parse(body)).catch((e) => log('指令处理出错：' + e.message)))
    await c.subscribeAsync(`${prefix}/${code}/commands`, { qos: 1 })
    clients[code] = c
  }))

  const publish = (code, topic, body) => clients[code].publishAsync(`${prefix}/${code}/${topic}`, JSON.stringify(body), { qos: 1 })
  async function sendReadings(code, items) {
    for (let i = 0; i === 0 || i < items.length; i += CHUNK) {
      const m = { messageNo: randomUUID(), items: items.slice(i, i + CHUNK) }
      if (down.has(code)) down.get(code).push(m)
      else await publish(code, 'readings', m)
    }
  }
  function sample(t, list = points) {
    const e = electric(t, storage)
    const out = {}
    for (const p of list) {
      if (silent.has(p.point_code)) continue
      const value = fixed.has(p.address) ? fixed.get(p.address) : valueOf(p, t, e, storage, devices.get(p.point_code))
      if (value === undefined) continue
      ;(out[p.gateway] ??= []).push({ address: p.address, value: round(value), quality: value === null ? 'MISSING' : 'GOOD', collectedAt: iso(t) })
    }
    return out
  }
  async function tick(t = Date.now()) {
    storage.step(t)
    devices.forEach(warm)
    const out = sample(t)
    for (const code of gateways) await sendReadings(code, out[code] || []) // 没读数也发空的，表示网关还在
  }
  /** 马上补报一台设备，页面不用等下一分钟 */
  async function report(pointCode) {
    const out = sample(Date.now(), points.filter((p) => p.point_code === pointCode))
    for (const [code, items] of Object.entries(out)) await sendReadings(code, items)
  }

  async function onCommand(gateway, c) {
    log(`${gateway} 收到指令 ${c.commandNo} ${c.pointCode} ${c.command} ${JSON.stringify(c.params)}`)
    if (Date.parse(c.expiresAt) < Date.now() || ackMode === 'silent') return
    const d = devices.get(c.pointCode)
    let problem = ackMode === 'fail' ? '设备拒绝执行' : d ? null : '网关里没有这台设备'
    if (!problem) problem = apply(d, c)
    await publish(gateway, 'acks', { commandNo: c.commandNo, succeeded: !problem, message: problem })
    if (problem) return
    await report(c.pointCode)
    if (c.command === 'OPEN_DOOR') setTimeout(() => report(c.pointCode).catch(() => {}), 5200)
  }
  function apply(d, { command, params: p }) {
    switch (command) {
      case 'POWER_ON': d.on = true; return null
      case 'POWER_OFF': d.on = false; return null
      case 'SET_TEMP': d.set = p.tempC; return null
      case 'SET_MODE': d.mode = p.mode; return null
      case 'SET_FAN': d.fan = p.speed; return null
      case 'SET_BRIGHTNESS': d.bright = p.brightnessPct; d.on = p.brightnessPct > 0; return null
      case 'OPEN_DOOR': d.openUntil = Date.now() + 5000; return null
      case 'STORAGE_PLAN': storage.plans.push(p); return null
      case 'STORAGE_PLAN_CANCEL': {
        const left = storage.plans.filter((x) => x.planNo !== p.planNo)
        if (left.length === storage.plans.length) return '没有这个计划'
        storage.plans = left
        return null
      }
      default: return '不支持这条指令'
    }
  }

  // ———— 过闸 ————
  let passed = null // 过闸报到哪一刻了
  async function pass(now = Date.now()) {
    const from = passed ?? Math.min(midnight(now), now - history * 60 * MIN)
    const due = []
    for (let d = midnight(from); d <= now; d += DAY) due.push(...dayPassages(d, people, gates).filter((x) => x.passedAt > from && x.passedAt <= now))
    // 车停到空车位上，走了让出来
    const cars = due.filter((x) => x.plateNo)
    const free = cars.length ? rows(database, "SELECT space_no FROM parking_spaces WHERE status = 'FREE' AND usage_type <> 'VISITOR' AND deleted_at IS NULL ORDER BY random()").map((x) => x.space_no) : []
    const parked = {}
    for (const x of cars) {
      if (x.direction === 'IN') parked[x.plateNo] = x.spaceNo = free.pop()
      else if (parked[x.plateNo]) free.push(parked[x.plateNo])
    }
    for (const [gateway, type] of [['GW-PARKING', 'VEHICLE'], ['GW-ACCESS', 'PERSON']]) {
      const items = due.filter((x) => x.subjectType === type).map((x) => ({ ...x, passedAt: iso(x.passedAt) }))
      while (items.length) await publish(gateway, 'passages', { messageNo: randomUUID(), items: items.splice(0, CHUNK) })
    }
    passed = now // 发完才往前走，没发出去的下次重发
  }
  const passage = (p) => publish(p.subjectType === 'VEHICLE' ? 'GW-PARKING' : 'GW-ACCESS', 'passages', { messageNo: randomUUID(), items: [{ recordNo: randomUUID(), passedAt: iso(Date.now()), ...p }] })
  const recognition = (r) => publish('GW-SECURITY', 'recognitions', { messageNo: randomUUID(), items: [{ recordNo: randomUUID(), capturedAt: iso(Date.now()), box: [0.44, 0.36, 0.12, 0.42], snapshot: SNAPSHOT, ...r }] })

  /** 摄像机认出一个人或一辆车，都是正常结果 */
  async function see() {
    const cams = points.filter((p) => p.code === 'video_online' && !silent.has(p.point_code))
    const cam = cams[Math.floor(Math.random() * cams.length)]
    if (cam) await recognition({ cameraChannelNo: cam.point_code, algorithmCode: 'ABNORMAL', resultCode: Math.random() < 0.8 ? 'PERSON' : 'VEHICLE', confidencePct: 85 + Math.floor(Math.random() * 14) })
  }

  // ———— 算法服务 ————
  const model = (topic, item) => publish('GW-MODEL', topic, { messageNo: randomUUID(), items: [{ modelName: '模拟器', ...item }] })

  /** 往后 24 小时的负荷和离园，都照前一天同时刻的数上下浮动一点 */
  async function forecast(now = Date.now()) {
    const batchNo = randomUUID()
    const generatedAt = iso(now)
    const near = (name, t, v) => v * (0.97 + 0.06 * noise(name, Math.floor(t / MIN)))
    const start = Math.floor(now / QUARTER) * QUARTER
    const load = Array.from({ length: 96 }, (_, i) => start + i * QUARTER).map((t) => ({ t, kw: round(near('load', t, electric(t - DAY, storage).load)) }))
    await model('forecasts', { batchNo, kind: 'LOAD', generatedAt, points: load.map(({ t, kw }) => ({ time: iso(t), value: kw })) })
    for (const [kind, subject] of [['PEOPLE_LEAVE', 'PERSON'], ['CAR_LEAVE', 'VEHICLE']]) {
      const past = rows(database, `SELECT extract(epoch FROM hour_start) * 1000 AS t, sum(out_count)::int AS n FROM access_hourly
        WHERE subject_type = '${subject}' AND hour_start >= date_trunc('hour', now()) - interval '1 day' AND hour_start < date_trunc('hour', now())
        GROUP BY hour_start ORDER BY hour_start`)
      if (past.length) await model('forecasts', { batchNo, kind, generatedAt, points: past.map(({ t, n }) => ({ time: iso(t + DAY), value: Math.round(near(kind, t, n)) })) })
      else log(`过去一天没有${subject === 'PERSON' ? '人员' : '车辆'}过闸，离园预测不报`)
    }
    await suggest(load)
  }

  /** 从预计超上限的时候起，把开着的 5 台空调各调 2 ℃。一天只报一个 */
  async function suggest(load) {
    const limit = rows(database, 'SELECT limit_kw FROM load_limits WHERE valid_from <= now() ORDER BY valid_from DESC LIMIT 1')[0]?.limit_kw
    const first = load.findIndex((p) => limit != null && p.kw > limit)
    if (first < 0) return
    let last = first
    const day = (p) => iso(p.t + 8 * 60 * MIN).slice(0, 10) // 北京时间的日期，方案不跨天
    while (load[last + 1]?.kw > limit && day(load[last + 1]) === day(load[first])) last++
    const over = load.slice(first, last + 1)
    const usable = points.filter((p) => p.code === 'set_temp_c' && devices.get(p.point_code).on && !silent.has(p.point_code)).slice(0, 5)
    if (!usable.length) return
    const actions = usable.map(({ point_code: pointCode }) => {
      const d = devices.get(pointCode)
      const tempC = Math.min(30, Math.max(16, d.set + (d.mode === 'COOL' ? 2 : -2)))
      return { pointCode, command: 'SET_TEMP', params: { tempC }, action: `温度设定调到 ${tempC} ℃`, cutKw: 0.5 }
    })
    await model('strategies', {
      strategyNo: 'SIM-' + day(over[0]), title: '空调调 2 ℃', startAt: iso(over[0].t), endAt: iso(over.at(-1).t + QUARTER),
      forecastPeakKw: Math.max(...over.map((p) => p.kw)), expectedCutKw: actions.length * 0.5, actions,
    })
  }

  /** 给重点设备打分。有读数超出正常范围的打 60 分，写一句话；其他的 90 分上下 */
  async function diagnose(now = Date.now()) {
    const keys = rows(database, `SELECT d.point_code, string_agg(a.name, '、') AS off FROM devices d LEFT JOIN v_point_abnormal a ON a.device_id = d.id
      WHERE d.is_key AND d.deleted_at IS NULL AND d.point_code IS NOT NULL GROUP BY d.id ORDER BY d.id`)
    const items = keys.map(({ point_code: pointCode, off }) => ({
      pointCode, diagnosedAt: iso(now), healthScore: off ? 60 : round(88 + 10 * noise(pointCode, Math.floor(now / DAY))), conclusion: off ? off + '不正常，去现场检查' : undefined,
    }))
    if (items.length) await publish('GW-MODEL', 'diagnoses', { messageNo: randomUUID(), items })
  }

  /** 补发过去的数据：供配电和电表每分钟一条，其他每半小时一条。攒成大包发，免得消息太多把队列挤满 */
  async function sendHistory(hours) {
    const end = Math.floor(Date.now() / MIN) * MIN
    const main = points.filter((p) => /POWER|ENERGY/.test(p.gateway))
    const packs = {}
    const flush = async (least) => {
      for (const [code, items] of Object.entries(packs)) while (items.length > least) await publish(code, 'readings', { messageNo: randomUUID(), items: items.splice(0, 2000) })
    }
    for (let t = end - hours * 60 * MIN, i = 0; t < end; t += MIN, i++) {
      const out = sample(t, i % 30 === 0 ? points : main)
      for (const [code, items] of Object.entries(out)) (packs[code] ??= []).push(...items)
      await flush(2000)
    }
    await flush(0)
    log(`补发了过去 ${hours} 小时的数据`)
  }

  const control = {
    points,
    tick,
    report,
    storage,
    passage,
    recognition,
    forecast,
    diagnose,
    /** 把一个测点固定成某个值。value 传 null 表示测不到，传 undefined 恢复 */
    async set(address, value) {
      const p = points.find((x) => x.address === address)
      if (!p) throw new Error('没有这个测点地址：' + address)
      if (value === undefined) fixed.delete(address)
      else fixed.set(address, value)
      await report(p.point_code)
    },
    deviceOffline: (pointCode, offline = true) => void (offline ? silent.add(pointCode) : silent.delete(pointCode)),
    /** 网关断网，期间的读数攒着；恢复后先补发 */
    async gatewayOnline(code, online) {
      if (!online) return void (down.has(code) || down.set(code, []))
      const kept = down.get(code) || []
      down.delete(code)
      for (const m of kept) await publish(code, 'readings', m)
    },
    setAckMode: (mode) => void (ackMode = mode),
    async stop() {
      timers.forEach(clearInterval)
      clearTimeout(first)
      server?.close()
      await Promise.all(Object.values(clients).map((c) => c.endAsync()))
    },
  }

  const actions = {
    '/set': (b) => control.set(b.address, 'value' in b ? b.value : undefined),
    '/device': (b) => control.deviceOffline(b.pointCode, b.offline),
    '/gateway': (b) => control.gatewayOnline(b.code, b.online),
    '/acks': (b) => control.setAckMode(b.mode),
    '/passage': passage,
    '/recognition': recognition,
    '/tick': () => tick(),
    '/forecast': () => forecast(),
    '/diagnose': () => diagnose(),
  }
  const server = port === null ? null : createServer(async (req, res) => {
    const reply = (code, body) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body))
    try {
      let text = ''
      for await (const c of req) text += c
      if (req.method === 'GET') return reply(200, { points: points.length, devices: devices.size, fixed: Object.fromEntries(fixed), silent: [...silent], down: [...down.keys()], ackMode, soc: storage.soc, plans: storage.plans })
      if (!actions[req.url]) return reply(404, { message: '没有这个操作，看 README.md' })
      await actions[req.url](text ? JSON.parse(text) : {})
      reply(200, { ok: true })
    } catch (e) {
      reply(400, { message: e.message })
    }
  }).listen(port, '127.0.0.1')

  await tick()
  const timers = []
  const first = setTimeout(() => {
    const run = () => tick().catch((e) => log('发送出错：' + e.message))
    run()
    timers.push(setInterval(run, MIN))
  }, MIN - (Date.now() % MIN))
  if (passages) {
    await pass()
    timers.push(setInterval(() => pass().catch((e) => log('过闸出错：' + e.message)), 30_000))
    timers.push(setInterval(() => see().catch((e) => log('识别出错：' + e.message)), 30_000))
  }
  if (history) await sendHistory(history)
  if (models) {
    const run = () => forecast().then(() => diagnose()).catch((e) => log('算法服务出错：' + e.message))
    await run()
    timers.push(setInterval(run, 10 * MIN))
  }
  return control
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (name, value) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? value
  const log = (m) => console.log(new Date().toLocaleTimeString('zh-CN', { hour12: false }), m)
  const s = await startSimulator({
    url: process.env.PARK_MQTT_URL || undefined,
    prefix: process.env.PARK_MQTT_PREFIX || undefined,
    database: arg('database', 'park'),
    port: +arg('port', 8090),
    history: +arg('history', 0),
    passages: true,
    models: process.argv.includes('--models'),
    log,
  })
  log(`在跑：${s.points.length} 个测点，每分钟一次。控制口 http://127.0.0.1:${arg('port', 8090)}`)
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => s.stop().finally(() => process.exit(0)))
}
