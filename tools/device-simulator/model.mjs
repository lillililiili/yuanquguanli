// 模拟器里的“园区”：任意时刻每个测点应该是多少。
// 用电都由同一套负荷曲线算出，所以电表、出线、变压器、关口之间对得上。
const MIN = 60_000
const EPOCH = Date.parse('2026-01-01T00:00:00+08:00') // 累计电量从这天算起，重启也不会变小
const DAY = 1440
const TOTAL_PEAK = 760 // 楼里同时用电最高约这么多千瓦
const AUX = 18 // 配电房和储能站自己用电
const CATEGORY = { hvac: 0.42, lighting: 0.23, power: 0.21, other: 0.14 }
const AREA = { B1: 21600, B2: 17200, B3: 9800, B4: 7400, B5: 3200 }
const FLOORS = { B1: 12, B2: 8, B3: 5, B4: 4, B5: 2 }
const AREA_SUM = Object.values(AREA).reduce((a, b) => a + b)

const bump = (h, from, to, soft) => 1 / (1 + Math.exp((from - h) / soft)) - 1 / (1 + Math.exp((to - h) / soft))
const SHAPE = {
  hvac: (h) => 0.14 + 0.86 * bump(h, 7.6, 18.6, 0.45) * (0.88 + 0.12 * Math.cos(((h - 9) / 24) * 2 * Math.PI)),
  lighting: (h) => 0.12 + 0.68 * bump(h, 7.8, 18.8, 0.3) + 0.2 * bump(h, 16.6, 20.5, 0.4),
  power: (h) => 0.2 + 0.8 * bump(h, 8, 17.8, 0.5) * (1 - 0.25 * bump(h, 11.8, 13.4, 0.2)),
  other: (h) => 0.35 + 0.65 * bump(h, 8.2, 18, 0.6),
}
/** 稳定的伪随机，同一个名字同一时刻总是同一个数，0～1 */
export function noise(name, n = 0) {
  let x = 2166136261 ^ n
  for (let i = 0; i < name.length; i++) x = Math.imul(x ^ name.charCodeAt(i), 16777619)
  x = Math.imul(x ^ (x >>> 15), 2246822507)
  x = Math.imul(x ^ (x >>> 13), 3266489909)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

// 每类用电一天里每分钟的比例，以及从零点累加到这一分钟的千瓦时（按 1 千瓦算）。休息日低一半
const TABLE = {}
for (const [c, f] of Object.entries(SHAPE)) {
  TABLE[c] = [1, 0.5].map((scale) => {
    const kw = Array.from({ length: DAY }, (_, m) => scale * f(m / 60) * (0.97 + 0.06 * noise(c, m)))
    const kwh = [0]
    for (const v of kw) kwh.push(kwh.at(-1) + v / 60)
    return { kw, kwh }
  })
}
const place = (t) => {
  const m = Math.floor((t - EPOCH) / MIN)
  return { day: Math.floor(m / DAY), minute: ((m % DAY) + DAY) % DAY }
}
const isRest = (day) => ((day + 4) % 7) % 6 === 0 // 2026-01-01 是周四；周六、周日休息
const pick = (c, day) => TABLE[c][isRest(day) ? 1 : 0]
const dayTotals = {}
function kwhBefore(c, day) {
  const sums = (dayTotals[c] ??= [0])
  for (let d = sums.length; d <= day; d++) sums[d] = sums[d - 1] + pick(c, d - 1).kwh[DAY]
  return sums[day]
}

function floorPeak(b, f) {
  const n = FLOORS[b]
  const weight = (i) => 0.8 + 0.4 * noise(b + i)
  let sum = 0
  for (let i = 1; i <= n; i++) sum += weight(i)
  return (TOTAL_PEAK * AREA[b] * weight(f)) / AREA_SUM / sum
}
function floor(b, f, t) {
  const { day, minute } = place(t)
  const peak = floorPeak(b, f)
  const out = { kw: 0, kwh: 0 }
  for (const [c, share] of Object.entries(CATEGORY)) {
    const e = peak * share * (kwhBefore(c, day) + pick(c, day).kwh[minute])
    out[c] = e
    out.kwh += e
    out.kw += peak * share * pick(c, day).kw[minute]
  }
  return out
}

// 出线柜各带哪些楼层
const FEEDS = {
  FD1: [['B1', [1, 2, 3, 7, 8, 9, 10, 11, 12]]], FD2: [['B4', [1, 2, 3, 4]]], FD3: [['B5', [1, 2]]], FD4: [],
  FD5: [['B2', [1, 2, 3, 4, 5, 6, 7, 8]]], FD6: [['B3', [1, 2, 3, 4, 5]]], FD7: [['B1', [4, 5, 6]]],
}
const feederKw = (k, t) => FEEDS[k].reduce((s, [b, fs]) => s + fs.reduce((x, f) => x + floor(b, f, t).kw, 0), k === 'FD4' ? AUX : 0)

const PV_KW = { 'PV-01': 160, 'PV-02': 160 }
function pv(name, t) {
  const { day, minute } = place(t)
  const at = (m) => {
    const h = m / 60
    if (h < 7.4 || h > 17) return 0
    return PV_KW[name] * 0.62 * (0.55 + 0.45 * noise('cloud', day)) * Math.sin(((h - 7.4) / 9.6) * Math.PI) ** 1.3 * (0.94 + 0.06 * noise(name, m))
  }
  let kwh = 0
  for (let m = 0; m < minute; m++) kwh += at(m) / 60
  return { kw: at(minute), kwh }
}

/** 储能：没有计划就待命；有计划，到点按计划充放，到上下限停。 */
export class Storage {
  capacity = 2000
  soc = 62
  plans = []
  last = null
  kw(t) {
    const p = this.plans.find((x) => t >= Date.parse(x.startAt) && t < Date.parse(x.endAt))
    if (!p) return 0
    if (p.mode === 'CHARGE') return this.soc >= (p.maxSocPct ?? 95) ? 0 : -p.powerKw
    return this.soc <= (p.minSocPct ?? 10) ? 0 : p.powerKw
  }
  step(t) {
    if (this.last && t > this.last) this.soc = Math.min(100, Math.max(0, this.soc - ((this.kw(this.last) * (t - this.last)) / 3_600_000 / this.capacity) * 100))
    this.last = t
    this.plans = this.plans.filter((p) => t < Date.parse(p.endAt))
  }
}

const amps = (kw, kv, pf = 0.95) => Math.abs(kw) / (Math.sqrt(3) * kv * pf)

/** 全园的电，一个时刻算一次 */
export function electric(t, storage) {
  const fd = Object.fromEntries(Object.keys(FEEDS).map((k) => [k, feederKw(k, t)]))
  const pv1 = pv('PV-01', t)
  const pv2 = pv('PV-02', t)
  const store = storage.kw(t)
  // 1 号变压器带 FD1～FD4 和储能，2 号带 FD5～FD7 和光伏
  const side1 = fd.FD1 + fd.FD2 + fd.FD3 + fd.FD4 - store
  const side2 = fd.FD5 + fd.FD6 + fd.FD7 - pv1.kw - pv2.kw
  const { day, minute } = place(t)
  return { fd, pv1, pv2, store, side1, side2, load: Object.values(fd).reduce((a, b) => a + b), n: day * DAY + minute }
}

const jitter = (name, n, center, range) => center + (noise(name, n) - 0.5) * 2 * range

/** 一个测点在某一时刻的值。code 见 R__m03_gateways_points.sql；没有的返回 undefined */
export function valueOf(point, t, e, storage, device) {
  const { point_code: pc, code, category } = point
  const n = e.n
  const key = pc + code
  const floorMeter = /^(B\d)-F(\d+)-MTR$/.exec(pc)
  if (floorMeter) {
    const f = floor(floorMeter[1], +floorMeter[2], t)
    return { power_kw: f.kw, energy_kwh: f.kwh, energy_hvac_kwh: f.hvac, energy_lighting_kwh: f.lighting, energy_power_kwh: f.power, energy_other_kwh: f.other }[code]
  }
  if (pc === 'P1-MTR') {
    if (code === 'power_kw') return e.load
    let sum = AUX * ((t - EPOCH) / 3_600_000)
    for (const [b, c] of Object.entries(FLOORS)) for (let i = 1; i <= c; i++) sum += floor(b, i, t).kwh
    return sum
  }
  const hv = /^P1-HV([1-4])$/.exec(pc)
  if (hv) {
    const kw = +hv[1] <= 2 ? e.side1 : e.side2
    return {
      switch: 1, power_kw: kw, current_a: amps(kw, 10), voltage_kv: jitter('u' + hv[1], n, 10.15, 0.06),
      power_factor: jitter('pf' + hv[1], n, 0.952, 0.008), frequency_hz: jitter('hz', n, 50, 0.02),
      thdu_pct: jitter('thd' + hv[1], n, 2.1, 0.3), unbalance_pct: jitter('un' + hv[1], n, 0.8, 0.2),
    }[code]
  }
  const fd = /^P1-(FD\d)$/.exec(pc)
  if (fd) return { switch: 1, power_kw: e.fd[fd[1]], current_a: amps(e.fd[fd[1]], 0.4) }[code]
  if (pc === 'P1-CAB3') return code === 'switch' ? 0 : undefined // 母联平时分闸
  if (pc === 'P1-CAB1' || pc === 'P1-CAB2') return { switch: 1, current_a: amps(pc === 'P1-CAB1' ? e.side1 : e.side2, 0.4) }[code]
  if (category === 'TRANSFORMER') {
    const kva = Math.abs(pc === 'P1-TR1' ? e.side1 : e.side2) / 0.952
    return { apparent_kva: kva, oil_temp_c: 42 + kva * 0.055 + jitter(pc, n, 0, 0.6) }[code]
  }
  if (category === 'PV_INVERTER') {
    const p = pc === 'PV-01' ? e.pv1 : e.pv2
    return { power_kw: p.kw, today_kwh: p.kwh, inner_temp_c: 12 + p.kw * 0.25 + jitter(pc, n, 0, 0.5) }[code]
  }
  if (category === 'PCS') return { power_kw: e.store, module_temp_c: 26 + Math.abs(e.store) * 0.03 + jitter(pc, n, 0, 0.4) }[code]
  if (category === 'BMS') {
    return { soc_pct: storage.soc, available_kwh: Math.max(0, ((storage.soc - 10) / 100) * storage.capacity), max_temp_c: 24 + Math.abs(e.store) * 0.015 + jitter(pc, n, 0, 0.3) }[code]
  }
  const d = device
  switch (category) {
    case 'AC': return { switch: d.on ? 1 : 0, room_temp_c: d.room + jitter(key, n, 0, 0.15), set_temp_c: d.set, mode: d.mode, fan_speed: d.fan, power_kw: d.on ? 0.7 + Math.abs(d.set - d.room) * 0.25 + 0.2 * noise(key, n) : 0 }[code]
    case 'LIGHT': return { switch: d.on ? 1 : 0, brightness_pct: d.on ? d.bright : 0, power_kw: d.on ? d.bright * 0.004 : 0 }[code]
    case 'SMOKE': return { smoke_dbm: jitter(key, n, 0.02, 0.006), temp_c: jitter(pc, Math.floor(n / 20), 22, 1.5), co_ppm: jitter(key, n, 2, 1) }[code]
    case 'ENV': return { temp_c: jitter(pc, Math.floor(n / 30), 22.5, 1.5), humidity_pct: jitter(key, Math.floor(n / 15), 42, 5), co2_ppm: jitter(key, Math.floor(n / 10), 560, 90), pm25: jitter(key, Math.floor(n / 10), 20, 7) }[code]
    case 'DOOR': return t < (d.openUntil || 0) ? 1 : 0
    case 'CAMERA': return 1
    case 'PERIMETER': return code === 'ARMED' ? 1 : 0
    case 'FAN': return { switch: d.on ? 1 : 0, current_a: d.on ? jitter(key, n, 6.4, 0.3) : 0, air_volume: d.on ? jitter(key, n, 3600, 90) : 0 }[code]
    case 'AHU': return { switch: d.on ? 1 : 0, filter_pa: d.on ? jitter(key, n, 102, 4) : 0, current_a: d.on ? jitter(key, n, 7.1, 0.2) : 0, air_volume: d.on ? jitter(key, n, 4900, 60) : 0 }[code]
  }
}

/** 设备刚开始的状态。风机都开着，空调和照明约九成开着 */
export function initialDevice({ point_code: pc, category }) {
  return { on: category === 'FAN' || category === 'AHU' || noise(pc) < 0.9, set: 22 + Math.floor(noise(pc, 1) * 3), room: 20 + noise(pc, 2) * 3, mode: 'HEAT', fan: 'MID', bright: 60 + Math.floor(noise(pc, 3) * 5) * 10 }
}

/** 室温每分钟往设定温度靠一点；关了就慢慢降 */
export function warm(d) {
  d.room += ((d.on ? d.set : 17) - d.room) * (d.on ? 0.08 : 0.01)
}

/** 北京时间当天零点 */
export const midnight = (t) => EPOCH + place(t).day * DAY * MIN

/**
 * 一天里谁几点过哪个闸，按时间排好。同一天算几遍都一样，编号也一样，所以重启后重发不会多记。
 * 八成的人 7:30～9:30 来，17:00～19:30 走，中间有人出去一趟；休息日只来一成半。有车的人开车来。
 * @param start 这天零点
 * @param people [{ person_no, plate_no }]，没车的 plate_no 是 null
 * @param gates [{ code, name, type }]，名字里有“入口”的车道只进，有“出口”的只出
 */
export function dayPassages(start, people, gates) {
  const { day } = place(start)
  const date = new Date(start + 8 * 60 * MIN).toISOString().slice(0, 10)
  const doors = gates.filter((g) => g.type === 'PERSON')
  const lanes = { IN: gates.filter((g) => g.type === 'VEHICLE' && !g.name.includes('出口')), OUT: gates.filter((g) => g.type === 'VEHICLE' && !g.name.includes('入口')) }
  const out = []
  for (const { person_no: personNo, plate_no: plateNo } of people) {
    const r = (tag) => noise(personNo + tag, day)
    if (r('来') > (isRest(day) ? 0.15 : 0.8)) continue
    const at = (tag, from, hours) => start + Math.round((from + ((r(tag) + r(tag + '2')) / 2) * hours) * 3600) * 1000 // 两头人少，中间人多
    const trips = [[at('到', 7.5, 2), 'IN'], [at('走', 17, 2.5), 'OUT']]
    if (r('出门') < 0.3) {
      const leave = at('出去', 10, 5)
      trips.push([leave, 'OUT'], [leave + (20 + Math.floor(60 * r('回来'))) * MIN, 'IN'])
    }
    trips.forEach(([t, direction], i) => {
      const add = (no, gate, passedAt, x) => gate && out.push({ recordNo: `${date}-${no}-${i}`, gateCode: gate.code, direction, result: 'PASSED', passedAt, ...x })
      const pick = (list) => list[Math.floor(r('闸' + i) * list.length)]
      const person = { subjectType: 'PERSON', personNo }
      const wrong = r('认错' + i) < 0.02
      if (wrong) add(personNo + '-X', pick(doors), t - 15_000, { ...person, method: 'FACE', result: 'DENIED', denyReason: '人脸不匹配' })
      add(personNo, pick(doors), t, { ...person, method: wrong || r('刷卡' + i) < 0.3 ? 'CARD' : 'FACE' })
      if (plateNo) add(plateNo, pick(lanes[direction]), t + (direction === 'IN' ? -MIN : MIN), { subjectType: 'VEHICLE', plateNo, method: 'PLATE' })
    })
  }
  return out.sort((a, b) => a.passedAt - b.passedAt)
}
