// 园区离线负荷曲线。保留原有日内形状，在统一的分钟网格上积分并比较方案。
// 预测只影响未来方案，不回写计量值或事后抬高节能实绩。
export const LIMIT = 900
export const CARBON_FACTOR = 0.5
export const SECTIONS = ['空调系统', '照明系统', '动力设备', '数据机房及其他']
export const PERCENTAGES = [42, 23, 21, 14]
export const REDUCTION = [38.2, 12.6, 15.5]
export const PLAN_SAVINGS = 186
export const BATTERY_SOC = 68
export const BATTERY_MWH = 2
export const PV_KWH = 1246
const PEAK_MIN = 15 * 60 + 8
const PLAN_RATIO = 1 - REDUCTION.reduce((sum, value) => sum + value, 0) / 938.6
const series = new Map()
const round = (value) => Math.round(value * 10) / 10
const clamp = (n, from, to) => Math.min(to, Math.max(from, n))

function profileMinute(m, day) {
  const h = m / 60
  const ramp = (a, b, t) => a + ((b - a) * (1 - Math.cos(Math.PI * clamp(t, 0, 1)))) / 2
  let load
  if (h < 6) load = 300 + 20 * Math.sin(h)
  else if (h < 8.5) load = ramp(310, 770, (h - 6) / 2.5)
  else if (h < 11.3) load = ramp(770, 905, (h - 8.5) / 2.8)
  else if (h < 12.2) load = ramp(905, 700, (h - 11.3) / 0.9)
  else if (h < 13.2) load = ramp(700, 760, h - 12.2)
  else if (m < PEAK_MIN) load = ramp(760, 938.6, (m - 792) / (PEAK_MIN - 792))
  else if (h < 17.5) load = ramp(938.6, 860, (m - PEAK_MIN) / (1050 - PEAK_MIN))
  else if (h < 19.5) load = ramp(860, 420, (h - 17.5) / 2)
  else load = ramp(420, 320, (h - 19.5) / 4.5)
  const ripple = Math.sin(h * 9.1 + day) * 14 + Math.sin(h * 23.7 + day * 2) * 8
  const weekend = day % 7 === 1 || day % 7 === 2
  const factor = (weekend ? 0.74 : 1) * (1 + Math.sin(day * 1.35) * 0.035)
  const fade = day ? 1 : Math.min(1, Math.pow((m - PEAK_MIN) / 100, 2))
  return round((load + ripple * fade) * factor)
}

// 累计量使用未取整的积分值，显示时再统一保留一位小数。
export function dayProfile(day = 0) {
  if (series.has(day)) return series.get(day)
  const values = [],
    cumulative = [0]
  for (let m = 0; m <= 1440; m++) {
    values.push(profileMinute(m, day))
    if (m) cumulative[m] = cumulative[m - 1] + (values[m - 1] + values[m]) / 120
  }
  const result = { values, cumulative }
  series.set(day, result)
  return result
}

export const minuteText = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
export const loadProfile = (h, day = 0) => dayProfile(day).values[clamp(Math.round(h * 60), 0, 1440)]
export const optimized = (kw) => round(kw * PLAN_RATIO)
export const trend = (now, prior) => (prior ? round((now / prior - 1) * 100) : null)
export const trendText = (n) =>
  n === null ? '无同期记录' : n === 0 ? '持平' : (n > 0 ? '↑ ' : '↓ ') + Math.abs(n).toFixed(1) + '%'

// 以 0.1 kWh 为最小单位，累计分摊后再作差，保证时段、楼栋、用能类别均能对账。
export function splitTotal(tenths, weights) {
  const sum = weights.reduce((a, b) => a + b, 0)
  let running = 0,
    previous = 0
  return weights.map((weight) => {
    running += weight
    const target = sum ? Math.round((tenths * running) / sum) : 0
    const value = target - previous
    previous = target
    return value
  })
}

export function splitRows(totals, columns) {
  let offset = 0
  let before = columns.map(() => 0)
  return totals.map((total) => {
    offset += total
    const after = splitTotal(offset, columns)
    const row = after.map((v, i) => v - before[i])
    before = after
    return row
  })
}

export function hourlyUse(minute) {
  const cumulative = dayProfile().cumulative
  const totals = Array.from(
    { length: Math.ceil(minute / 60) },
    (_, h) => Math.round(cumulative[Math.min((h + 1) * 60, minute)] * 10) - Math.round(cumulative[h * 60] * 10),
  )
  return splitRows(totals, PERCENTAGES).map((row) => row.map((v) => v / 10))
}

export function energyReading(s, sec) {
  const minute = clamp(Math.floor(sec / 60), 0, 1439)
  const { values, cumulative } = dayProfile()
  const prior = dayProfile(1)
  const end = Math.min(minute + 60, 1440)
  let peakMinute = minute + 1
  for (let m = minute + 2; m <= end; m++) {
    if (values[m] > values[peakMinute] || (values[m] === values[peakMinute] && m === PEAK_MIN)) peakMinute = m
  }
  const load = values[minute]
  const kwh = round(cumulative[minute])
  const baseline = values[peakMinute]
  const projected = optimized(baseline)
  const peak = s.energy.strategy ? projected : baseline
  const deltaKwh = trend(kwh, prior.cumulative[minute])
  const deltaLoad = trend(load, prior.values[minute])
  return {
    minute,
    end,
    load,
    kwh,
    carbon: (kwh * CARBON_FACTOR) / 1000,
    peak,
    peakMinute,
    peakTime: minuteText(peakMinute),
    baseline,
    projected,
    deltaKwh,
    deltaLoad,
    forecastLength: end - minute,
  }
}
