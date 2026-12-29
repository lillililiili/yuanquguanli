// 园区空间与设备基础数据（模拟）
export const PARK_NAME = '恒源园区'

// 等轴测坐标：x 向右下，y 向左下，单位为网格（约 4m）
export const BUILDINGS = [
  { id: 'B1', name: '综合办公楼', short: '办公楼', type: 'office', floors: 12, x: 10, y: 14, w: 15, d: 9, area: 21600, people: 612, color: '#dfe9ee', tagDy: 0 },
  { id: 'B2', name: '研发中心', short: '研发中心', type: 'rd', floors: 8, x: 34, y: 4, w: 18, d: 8, area: 17200, people: 386, color: '#e4ecef' },
  { id: 'B3', name: '实验楼', short: '实验楼', type: 'lab', floors: 5, x: 42, y: 20, w: 15, d: 9, area: 9800, people: 142, color: '#e9eef0', pv: true },
  { id: 'B4', name: '培训中心', short: '培训中心', type: 'train', floors: 4, x: 8, y: 36, w: 13, d: 9, area: 7400, people: 96, color: '#e6edef' },
  { id: 'B5', name: '职工食堂', short: '食堂', type: 'canteen', floors: 2, x: 26, y: 40, w: 10, d: 7, area: 3200, people: 32, color: '#ecf0f1' },
  { id: 'P1', name: '1号配电房', short: '配电房', type: 'power', floors: 1, x: 62, y: 34, w: 7, d: 6, area: 420, people: 0, color: '#eef1f2' },
  { id: 'E1', name: '储能站', short: '储能站', type: 'storage', floors: 1, x: 64, y: 44, w: 6, d: 4, area: 160, people: 0, color: '#f1f4f5' },
]

export const ZONES = [
  { id: 'PK', name: '停车场', x: 38, y: 34, w: 20, d: 14 },
  { id: 'GATE', name: '主入口', x: 30, y: 58, w: 10, d: 3 },
]

export const BUILDING_BY_ID = Object.fromEntries(BUILDINGS.map(b => [b.id, b]))

// 基于种子的伪随机，保证每次演示数据一致
export function rng(seed) {
  let s = typeof seed === 'string' ? [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) : seed
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

export const DEVICE_TYPES = {
  ac: { name: '空调末端', icon: 'Snowflake', unit: '°C' },
  light: { name: '智能照明', icon: 'Lightbulb', unit: '%' },
  smoke: { name: '烟温复合探测器', icon: 'Flame', unit: '' },
  cam: { name: '智能摄像机', icon: 'Camera', unit: '' },
  meter: { name: '智能电表', icon: 'Gauge', unit: 'kW' },
  door: { name: '门禁终端', icon: 'DoorOpen', unit: '' },
  env: { name: '环境传感器', icon: 'Thermometer', unit: '°C' },
  ahu: { name: '空气处理机组', icon: 'Fan', unit: '' },
  tr: { name: '干式变压器', icon: 'Zap', unit: '%' },
  fan: { name: '排风机', icon: 'Wind', unit: '' },
  cab: { name: '低压配电柜', icon: 'Server', unit: '' },
}

// 楼层用途与设备、告警地点共用同一份房间名称。房间号和设备编号沿用原布局。
const ROOM_NAMES = {
  office: ['综合办公室', '会议室', '运检办公室', '开放办公区', '档案室', '项目办公室', '生产管理室', '茶水间', '资料室', '弱电间', '洽谈室'],
  rd: ['研发工位区', '配电自动化室', '评审会议室', '电力通信室', '测试机房', '项目室', '数据分析室', '弱电间', '休息区', '讨论室', '成果展示室'],
  lab: ['仪器室', '电气实验室', '继保测试室', '计量校验室', '试验准备间', '试验数据室', '工器具室', '弱电间', '终端检测室', '试验值班室', '资料室'],
  train: ['实训室', '培训室', '报告厅', '研讨室', '培训办公室', '资料室', '休息区', '弱电间', '仿真实训室', '安全培训室', '工器具室'],
  canteen: ['就餐大厅', '备餐间', '清洗间', '仓储间', '洗消间', '员工更衣室', '后厨', '设备间', '用餐区', '配餐间', '值班室'],
}
const FLOOR_NAMES = {
  'B1-3': ['运检办公室', '第一会议室', '综合办公室', '开放办公区', '档案室', '第二会议室', '洽谈室', '资料室', '弱电间', '茶水间'],
  'B2-3': ['休息区', '评审会议室', '讨论室', '配电自动化室', '研发工位区', '弱电间', '空调机房', '电力通信室'],
  'B4-2': ['公共区', '实训室', '报告厅', '研讨室', '培训办公室', '资料室', '休息区', '弱电间', '仿真实训室', '安全培训室', '工器具室'],
  'B5-2': ['就餐大厅', '用餐区', '备餐间', '餐具回收区', '员工更衣室', '设备间', '洗消间', '配餐间', '仓储间', '值班室', '清洗间'],
}

// 生成楼层平面：上下两排房间 + 中间走廊
export function floorPlan(b, f) {
  const r = rng(b.id + '-' + f)
  const names = FLOOR_NAMES[b.id + '-' + f] || ROOM_NAMES[b.type] || ROOM_NAMES.office
  const rooms = []
  const W = 1000, H = 520, corridorY = 230, corridorH = 60
  let cx = 20
  let i = 0
  while (cx < W - 60) {
    const w = Math.min(W - 20 - cx, 120 + Math.floor(r() * 4) * 40)
    if (w < 80) break
    rooms.push({ id: `${b.id}-${f}0${++i}`, name: f === 1 && i === 1 && b.type !== 'canteen' ? '入口大厅' : names[i - 1], x: cx, y: 20, w, h: corridorY - 30 })
    // 保持原布局的随机数序列，切换名称不会改变房间数量和已有设备坐标。
    if (f !== 1 || i !== 1) r()
    cx += w + 10
  }
  cx = 20
  while (cx < W - 60) {
    const w = Math.min(W - 20 - cx, 140 + Math.floor(r() * 3) * 50)
    if (w < 80) break
    rooms.push({ id: `${b.id}-${f}${String(++i).padStart(2, '0')}`, name: names[i - 1], x: cx, y: corridorY + corridorH + 10, w, h: H - corridorY - corridorH - 30 })
    r()
    cx += w + 10
  }
  rooms.forEach((rm, k) => {
    rm.no = `${f}${String(k + 1).padStart(2, '0')}`
    rm.label = `${rm.no} ${rm.name}`
  })
  const devices = []
  rooms.forEach((rm, k) => {
    devices.push(mk(b, f, 'ac', k, rm, 0.3, 0.35, r))
    if (b.id === 'B2' && rm.no === '307') {
      devices.push({ id: 'AHU-3', type: 'ahu', name: '空气处理机组 AHU-3', x: rm.x + rm.w * .8, y: rm.y + rm.h * .72, room: rm.label, status: 'normal' })
    }
    devices.push(mk(b, f, 'light', k, rm, 0.7, 0.35, r))
    devices.push(mk(b, f, 'smoke', k, rm, 0.5, 0.72, r))
    if (k % 3 === 0) devices.push(mk(b, f, 'env', k, rm, 0.2, 0.75, r))
  })
  for (let c = 0; c < 4; c++) devices.push({ id: `${b.id}-F${f}-CAM${c + 1}`, type: 'cam', name: `${f}F走廊摄像机${c + 1}`, x: 80 + c * 280, y: corridorY + corridorH / 2, room: '走廊', status: 'normal' })
  devices.push({ id: `${b.id}-F${f}-DOOR1`, type: 'door', name: `${f}F东侧门禁`, x: W - 30, y: corridorY + corridorH / 2, room: '东门', status: 'normal' })
  devices.push({ id: `${b.id}-F${f}-MTR`, type: 'meter', name: `${f}F分项电表`, x: 30, y: corridorY + corridorH / 2, room: '强电井', status: 'normal' })
  return { W, H, corridorY, corridorH, rooms, devices }
}

function mk(b, f, type, k, rm, px, py, r) {
  const n = k + 1
  const t = DEVICE_TYPES[type]
  return { id: `${b.id}-F${f}-${type.toUpperCase()}${n}`, type, name: `${rm.no} ${t.name}`, x: rm.x + rm.w * px, y: rm.y + rm.h * py, room: rm.label, status: 'normal', v: Math.round(r() * 100) }
}

// 配电房专用平面
export function powerRoomPlan() {
  const W = 1000, H = 520
  const rooms = [
    { id: 'P1-HV', name: '高压室', label: '高压室', x: 20, y: 20, w: 300, h: 480 },
    { id: 'P1-TR', name: '变压器室', label: '变压器室', x: 330, y: 20, w: 330, h: 480 },
    { id: 'P1-LV', name: '低压室', label: '低压室', x: 670, y: 20, w: 310, h: 480 },
  ]
  const devices = [
    { id: 'P1-TR1', type: 'tr', name: '1#干式变压器 1250kVA', x: 420, y: 150, room: '变压器室', status: 'normal', v: 54 },
    { id: 'P1-TR2', type: 'tr', name: '2#干式变压器 1250kVA', x: 570, y: 150, room: '变压器室', status: 'normal', v: 86 },
    { id: 'P1-FAN1', type: 'fan', name: '排风机 F-01', x: 400, y: 420, room: '变压器室', status: 'normal' },
    { id: 'P1-FAN2', type: 'fan', name: '排风机 F-02', x: 600, y: 420, room: '变压器室', status: 'normal' },
    { id: 'P1-ENV1', type: 'env', name: '温湿度传感器 T-01', x: 495, y: 300, room: '变压器室', status: 'normal', v: 31 },
    { id: 'P1-CAM1', type: 'cam', name: '配电房智能摄像机', x: 640, y: 48, room: '变压器室', status: 'normal' },
    { id: 'P1-SMK1', type: 'smoke', name: '吸气式感烟探测器', x: 495, y: 60, room: '变压器室', status: 'normal' },
    { id: 'P1-CAB1', type: 'cab', name: '低压进线柜 1AA1', x: 730, y: 140, room: '低压室', status: 'normal' },
    { id: 'P1-CAB2', type: 'cab', name: '低压进线柜 2AA1', x: 830, y: 140, room: '低压室', status: 'normal' },
    { id: 'P1-CAB3', type: 'cab', name: '母联柜 AA-ML', x: 930, y: 140, room: '低压室', status: 'normal' },
    { id: 'P1-MTR', type: 'meter', name: '园区总表 M-0', x: 780, y: 380, room: '低压室', status: 'normal' },
    { id: 'P1-HV1', type: 'cab', name: '10kV 进线柜', x: 100, y: 160, room: '高压室', status: 'normal' },
    { id: 'P1-HV2', type: 'cab', name: '10kV 计量柜', x: 220, y: 160, room: '高压室', status: 'normal' },
    { id: 'P1-DOOR', type: 'door', name: '配电房门禁', x: 170, y: 480, room: '高压室', status: 'normal' },
  ]
  return { W, H, corridorY: 0, corridorH: 0, rooms, devices }
}

export function getFloorPlan(bid, f) {
  const b = BUILDING_BY_ID[bid]
  if (bid === 'P1') return powerRoomPlan()
  if (bid === 'E1') {
    return { W: 1000, H: 520, rooms: [{ id: 'E1-1', label: '储能舱 2MWh', name: '储能舱', x: 40, y: 40, w: 600, h: 440 }, { id: 'E1-2', label: 'PCS 变流器室', name: 'PCS', x: 660, y: 40, w: 300, h: 440 }],
      devices: [
        { id: 'E1-BMS', type: 'meter', name: 'BMS 电池管理系统', x: 200, y: 200, room: '储能舱', status: 'normal' },
        { id: 'E1-PCS', type: 'cab', name: 'PCS 500kW', x: 800, y: 200, room: 'PCS 变流器室', status: 'normal' },
        { id: 'E1-SMK', type: 'smoke', name: '储能舱复合探测器', x: 400, y: 120, room: '储能舱', status: 'normal' },
        { id: 'E1-ENV', type: 'env', name: '舱内温湿度', x: 400, y: 360, room: '储能舱', status: 'normal', v: 24 },
        { id: 'E1-CAM', type: 'cam', name: '储能站摄像机', x: 700, y: 440, room: 'PCS 变流器室', status: 'normal' },
      ] }
  }
  return floorPlan(b, f)
}

export const STAFF = [
  { id: 'u1', name: '张伟', role: '电气运维', team: '运维一班', phone: '138****2316', status: '在岗', pos: '配电房附近' },
  { id: 'u2', name: '李强', role: '暖通运维', team: '运维一班', phone: '139****7720', status: '在岗', pos: '研发中心 3F' },
  { id: 'u3', name: '王磊', role: '安保巡逻', team: '安保中队', phone: '137****0518', status: '巡逻中', pos: '停车场' },
  { id: 'u4', name: '刘洋', role: '安保值守', team: '安保中队', phone: '136****9932', status: '在岗', pos: '主入口岗亭' },
  { id: 'u5', name: '陈刚', role: '消防值班', team: '消防控制室', phone: '135****4471', status: '在岗', pos: '消控室' },
  { id: 'u6', name: '赵敏', role: '物业主管', team: '物业服务中心', phone: '186****3025', status: '在岗', pos: '综合办公楼 1F' },
]

export const CAMERAS = [
  { id: 'CAM-PK-07', name: '停车场东侧通道', zone: '停车场', scene: 'lane', algo: ['消防通道占用', '违停识别'] },
  { id: 'CAM-GT-01', name: '主入口 · 人行通道', zone: '主入口', scene: 'gate', algo: ['人脸识别', '尾随识别'] },
  { id: 'CAM-P1-01', name: '1号配电房 · 电气控制柜', zone: '配电房', scene: 'room', algo: ['离岗检测', '烟火识别'] },
  { id: 'CAM-PR-03', name: '北侧周界 03', zone: '周界', scene: 'fence', algo: ['周界入侵', '攀爬识别'] },
  { id: 'CAM-B3-41', name: '实验楼 4F 走廊', zone: '实验楼', scene: 'corridor', algo: ['烟火识别', '人员聚集'] },
  { id: 'CAM-B1-11', name: '综合办公楼大厅连廊', zone: '综合办公楼', scene: 'lobby', algo: ['人员密度', '物品遗留'] },
  { id: 'CAM-B5-02', name: '食堂后厨', zone: '职工食堂', scene: 'kitchen', algo: ['明火识别', '未戴口罩帽'] },
  { id: 'CAM-GT-02', name: '车库出入口', zone: '主入口', scene: 'carGate', algo: ['车牌识别', '逆行识别'] },
  { id: 'CAM-B2-01', name: '研发中心东门', zone: '研发中心', scene: 'door', algo: ['人脸识别', '尾随识别'] },
]
// 大屏和设备详情采用同一温湿度读数，未接入温湿度测点时由视图显示缺测。
export function environmentReading(id, alarm) {
  return { temperature: alarm ? 38.6 : id === 'P1-ENV1' ? 31.2 : id === 'E1-ENV' ? 24 : 23.1, humidity: 41 }
}

