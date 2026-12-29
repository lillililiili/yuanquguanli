import { P_GATES, C_GATES } from './access'

// 以预约编号归并已通过的通行流水。审批只发放本次访问权限，人、车分别完成一次进出。
export function visitFacts(visitor, records) {
  const rows = records.filter(row => row.vis === visitor.id && row.res === '通过')
  const personIn = rows.find(row => !row.car && row.dir === '入')
  const personOut = rows.find(row => !row.car && row.dir === '出')
  const carIn = rows.find(row => row.car && row.plate === visitor.car && row.dir === '入')
  const carOut = rows.find(row => row.car && row.plate === visitor.car && row.dir === '出')
  const closed = !!personOut || visitor.status === '已离园'
  const granted = visitor.status === '已审批' || visitor.status === '已到访'
  const inside = !closed && (!!personIn || visitor.status === '已到访')
  const vehicleInside = !!carIn && !carOut
  const access = closed ? '已回收' : granted ? '已生效' : '未发放'
  const person = closed ? '已离园' : inside ? '在园' : '未入园'
  const vehicle = !visitor.car ? '未关联车辆' : carOut ? '已出场' : vehicleInside ? '在场' : '未入场'
  const space = carIn?.space
  const parking = space == null ? vehicleInside ? '未分配' : '无车位记录' : carOut ? '已释放' : '已分配'
  const options = []
  if (granted && !closed) options.push(inside ? '人员离园' : '人员入园')
  if (visitor.car && !carOut) {
    if (vehicleInside && (granted || closed)) options.push('车辆出场')
    else if (granted && !closed) options.push('车辆入场')
  }
  return { personIn, personOut, carIn, carOut, person, vehicle, parking, space, access, options, vehicleInside }
}

export const passageTypes = {
  人员入园: { car: false, dir: '入', gates: P_GATES },
  人员离园: { car: false, dir: '出', gates: P_GATES },
  车辆入场: { car: true, dir: '入', gates: C_GATES.in },
  车辆出场: { car: true, dir: '出', gates: C_GATES.out },
}
const plateKey = value => String(value || '').toUpperCase().replace(/[·.\s-]/g, '')

// 上游只提供已核验的单个通行事件。不能从预约时间、车牌或另一主体的记录推断人员进出。
export function passageRecord(visitor, ac, input, now, manual = false) {
  const { type, gate, plate, result, reason, checked } = input
  if (!visitor) return { error: '没有找到对应预约' }
  const route = Object.hasOwn(passageTypes, type) && passageTypes[type]
  if (!route || !route.gates.includes(gate)) return { error: '请核对通行类型与出入口' }
  if (manual && (checked !== true || typeof reason !== 'string' || !reason.trim())) return { error: '请填写异常原因并确认现场通行情况' }
  if (!manual && result !== '通过') return { error: '未通过识别，不更新通行状态' }
  const fact = visitFacts(visitor, ac.recs)
  if (!fact.options.includes(type)) return { error: '当前预约状态不允许此操作，或已有相同通行记录' }
  const { car, dir } = route
  const entering = dir === '入'
  if (car) {
    if (!visitor.car || plateKey(plate) !== plateKey(visitor.car)) return { error: '识别车牌与预约不符' }
    const current = ac.where[visitor.car]
    const last = ac.recs.findLast(row => row.car && row.res === '通过' && row.plate === visitor.car)
    if (entering && (current != null || last?.dir === '入')) return { error: '该车辆已在场，请核对车牌及预约' }
    if (!entering && (last?.vis !== visitor.id || last.dir !== '入' ||
        (current != null && ac.occ[current]?.vis !== visitor.id)))
      return { error: '入场记录与本次预约不匹配，请核对车辆' }
  }
  const way = manual ? '人工补登记' : car ? '车牌识别' : entering ? '访客二维码 + 人脸' : '人脸识别'
  const row = {
    k: `V-${visitor.id}-${car ? 'C' : 'P'}-${entering ? 'IN' : 'OUT'}`,
    t: now, dir, gate, way, vis: visitor.id, res: '通过', cls: 'green',
    source: manual ? 'manual' : 'auto',
    ...(manual ? { reason: reason.trim(), operator: '管理员 admin' } : {}),
    ...(car ? {
      car: true, kind: 'c', plate: visitor.car, obj: visitor.car,
      who: `访客车辆 · ${visitor.name}（受访人 ${visitor.host}）`,
    } : {
      kind: 'v', obj: '访客 ' + visitor.name,
      who: `访客 · ${visitor.org} · 受访人 ${visitor.host}`,
    }),
  }
  return { row, status: car ? visitor.status : entering ? '已到访' : '已离园' }
}
