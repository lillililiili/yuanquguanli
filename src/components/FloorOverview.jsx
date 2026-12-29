import { useState, useMemo, useRef, useEffect } from 'react'
import { getFloorPlan, DEVICE_TYPES, rng } from '../data/park'
import { activeEvents, devStatus, go, useStore } from '../store'
import Icon from './Icon'
import { ParkFloorVideo } from './CameraView'
import FloorDevicePanel from './FloorDevicePanel'

// 以楼层用能权重分摊建筑日用电量。告警处理不改变历史分摊比例。
export function floorReadings(building, totals) {
  const random = rng(building.id)
  const weights = Array.from(
    { length: building.floors },
    (_, i) => 60 + random() * 90 + (building.id === 'B1' && i === 2 ? 60 : 0),
  )
  const total = weights.reduce((sum, value) => sum + value, 0)
  let cumulative = 0,
    allocated = 0
  return weights.map((weight) => {
    cumulative += weight
    const next = Math.round((totals.kwh * cumulative) / total)
    const kwh = next - allocated
    allocated = next
    return { kwh, kw: +((totals.kw * weight) / total).toFixed(1) }
  })
}

const floorTypes = [
  ['all', '全部', []],
  ['hvac', '暖通', ['ac', 'ahu', 'fan']],
  ['light', '照明', ['light']],
  ['fire', '消防环境', ['env', 'smoke']],
  ['sec', '安防门禁', ['cam', 'door']],
  ['power', '电力', ['tr', 'cab', 'meter']],
]
// 事件位置有时指向关联传感器，不能将预测性预警误报为设备故障。
const floorAlertKey = { ahu: 'EV-1214-033', fire: 'EV-1214-032', power: 'EV-1214-031', door: 'EV-1214-027' }
const floorAbnormal = (d) => !!d.event || ['alarm', 'warn', 'offline', 'fault'].includes(d.st)
function floorDevice(d, state, events) {
  const event = events.find((e) => e.loc?.dev === d.id) || events.find((e) => e.relDevs?.includes(d.id))
  const original = devStatus(d.id, d.status, state)
  const st = event?.id === floorAlertKey.door ? 'offline' : original
  const assoc = event && (event.loc.dev !== d.id || [floorAlertKey.ahu, floorAlertKey.fire].includes(event.id))
  const short = {
    ac: '空调',
    ahu: '空调机组',
    smoke: '烟感',
    env: '温湿度',
    door: '门禁',
    meter: '电表',
    light: '照明',
    cam: '摄像机',
    tr: '变压器',
    fan: '排风机',
    cab: '配电柜',
  }[d.type]
  const name = d.name
    .replace(/^\d+\s+/, '')
    .replace(/^\d+F走廊/, '')
    .replace(/^\d+F/, '')
  const tone =
    st === 'offline'
      ? 'offline'
      : event?.level === '紧急' && !assoc
        ? 'danger'
        : event || st === 'warn' || st === 'alarm' || st === 'fault'
          ? 'warn'
          : 'ok'
  const controls = state.ctl?.[d.id] || {}
  let status = '正常'
  if (st === 'offline') status = '离线'
  else if (event?.id === floorAlertKey.ahu) status = '维护预警'
  else if (event?.id === floorAlertKey.fire) status = '关联预警'
  else if (st === 'run') status = '强排运行'
  else if (d.id === 'P1-FAN2' && event) status = '停转'
  else if (d.id === 'P1-TR2' && event) status = '高负载'
  else if (assoc) status = '关联告警'
  else if (event || st === 'alarm' || st === 'warn') status = '告警'
  else if (st === 'fault') status = '故障'
  else if ((d.type === 'ac' && controls.on === false) || (d.type === 'light' && controls.dim === 0)) status = '已关闭'
  else if (d.type === 'door' && controls.mode === '常闭') status = '常闭'
  return {
    ...d,
    st,
        short: d.id === 'E1-BMS' ? 'BMS ' : d.id === 'E1-PCS' ? 'PCS ' : short,
    brief: name,
    tone,
    statusText: status,
    event,
    assoc,
    icon: d.id === 'E1-BMS' ? 'BatteryCharging' : DEVICE_TYPES[d.type].icon,
  }
}
function floorDescribe(e) {
  const m = e.metric || {}
  if (e.id === floorAlertKey.ahu)
    return [
      '307 空调机房 · AHU-3 进风过滤器疑似堵塞',
      '模型置信度 ' + Math.round(e.source.conf * 100) + '%，设备位于 307 空调机房',
    ]
  if (e.id === floorAlertKey.power)
    return ['变压器室温度过高', '温湿度传感器 T-01 检测到 ' + m.value + '，超过 ' + m.thr + ' 阈值']
  if (e.id === floorAlertKey.door) return ['东门门禁已离线 ' + m.value, '人脸识别暂不可用，北门可正常通行']
  if (e.id === floorAlertKey.fire)
    return ['402 电气实验室出现火灾风险预警', '热释放指数 ' + m.value + '，预警值 ' + m.thr + '，烟感尚未报警']
  if (e.loc.dev === 'B1-F3-MTR')
    return ['空调分项功率升至 ' + m.value, '强电井 · 分项电表记录的负荷较历史同期 38 kW 高 63%']
  if (e.loc.dev === 'B4-F2-LIGHT1') return ['公共区域照明负荷异常', '当前 ' + m.value + '，空闲时段应不高于 0.8 kW']
  return [e.title, [e.place, m.label, m.value].filter(Boolean).join(' · ')]
}
function FloorIllustration({ room }) {
  const name = room.name
  const chair = (x, y, r = 0) => (
    <g transform={'translate(' + x + ' ' + y + ') rotate(' + r + ')'}>
      <rect x="-5.4" y="-4" width="10.8" height="9" rx="3" />
      <path d="M-6-1v-2q0-2.5 3-2.5h6q3 0 3 2.5v2" fill="none" />
    </g>
  )
  const plant = (x, y) => (
    <g transform={'translate(' + x + ' ' + y + ')'} stroke="#92bcaf">
      <circle r="7.5" fill="#f7fcfa" />
      <path d="M0 0Q-10-3-4-5Q2-5 0 0M0 0Q1-9 5-5Q7-1 0 0M0 0Q8 2 4 5Q0 6 0 0M0 0Q-2 8-5 4Q-7 1 0 0" fill="#badbcf" />
    </g>
  )
  const rack = (x, y, size = 33) => (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      <rect width={size} height="17" rx="2" />
      <rect width={size - 6} x="3" y="3" height="11" rx="1" fill="currentColor" fillOpacity=".08" />
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} d={'M' + (6 + (i * (size - 12)) / 4) + ' 6v5'} />
      ))}
    </g>
  )
  const desk = (x, y) => (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      <rect width="37" height="17" rx="2" />
      <rect fill="currentColor" fillOpacity=".17" x="11" y="3" width="15" height="3" rx="1" />
      <path d="M14 10h9" />
      {chair(18, 23, 180)}
    </g>
  )
  let furniture
  if (/就餐|用餐|包间/.test(name)) {
    furniture = (
      <>
        {[30, 70, 110].map((x) => (
          <g key={x}>
            {chair(x - 7, 12)}
            {chair(x + 7, 12)}
            <rect x={x - 15} y="20" rx="3" width="30" height="28" />
            {chair(x - 7, 56, 180)}
            {chair(x + 7, 56, 180)}
          </g>
        ))}
      </>
    )
  } else if (/后厨|备餐|配餐|洗消|清洗|餐具回收/.test(name)) {
    furniture = (
      <>
        <rect x="7" y="7" width="126" height="16" rx="3" />
        <rect x="15" y="10" width="25" height="10" rx="3" />
        {[68, 85, 102, 119].map((x) => (
          <circle key={x} cx={x} cy="15" r="5" />
        ))}
        <rect x="26" y="41" width="84" height="17" rx="3" />
        <path d="M54 42v15 M82 42v15" />
      </>
    )
  } else if (/休息|洽谈|入口|茶水|大厅/.test(name)) {
    furniture = (
      <>
        <rect x="31" y="6" width="78" height="20" rx="5" />
        <rect x="34" y="8" width="72" height="5" rx="2" />
        {[38, 60, 82].map((x) => (
          <rect key={x} x={x} y="13" width="22" height="13" rx="2" />
        ))}
        <rect x="49" y="35" width="42" height="16" rx="6" />
        <rect
          x="56"
          y="39"
          width="7"
          height="8"
          rx=".6"
          transform="rotate(-10,60,43)"
          fill="currentColor"
          fillOpacity=".14"
        />
        {[12, 108].map((x) => (
          <g key={x} transform={'translate(' + x + ' 36)'}>
            <rect width="20" height="21" rx="5" />
            <rect x="4" width="12" height="15" rx="3" />
            <path d="M3 16h14" />
          </g>
        ))}
        {plant(126, 12)}
        {plant(12, 12)}
      </>
    )
  } else if (/机房|弱电|柜|设备|变压|低压|高压|储能|PCS|档案|仓储|资料|更衣|工器具|仪器/.test(name)) {
    furniture = (
      <>
        {[9, 54, 99].map((x) => (
          <g key={x}>
            {rack(x, 7)}
            {rack(x, 40)}
          </g>
        ))}
      </>
    )
  } else if (/会议|讨论|项目|研讨|包间|经理/.test(name)) {
    const t = /讨论|研讨/.test(name)
    furniture = (
      <>
        {t ? (
          <>
            {chair(48, 15, -42)}
            {chair(92, 15, 42)}
            {chair(92, 53, 138)}
            {chair(48, 53, -138)}
            <circle cx="70" cy="34" r="21" />
            {plant(70, 34)}
          </>
        ) : (
          <>
            {[45, 70, 95].map((x) => (
              <g key={x}>
                {chair(x, 13)}
                {chair(x, 55, 180)}
              </g>
            ))}
            {chair(21, 34, -90)}
            {chair(119, 34, 90)}
            <rect x="30" y="21" width="80" height="26" rx="9" />
            <rect x="58" y="32" width="24" height="4" rx="2" fill="currentColor" fillOpacity=".2" />
          </>
        )}
        {plant(128, 9)}
        <path d="M5 22v24" strokeWidth="3" />
      </>
    )
  } else {
    furniture = (
      <>
        {[7, 52, 97].map((x) => (
          <g key={x}>
            {desk(x, 4)}
            {desk(x, 37)}
          </g>
        ))}
      </>
    )
  }
  return (
    <svg
      className="fl-drawing"
      viewBox="0 0 140 68"
      fill="white"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {furniture}
    </svg>
  )
}
function FloorStatus({ d }) {
  return (
    <span className={'fl-status ' + d.tone}>
      <Icon name={d.tone === 'ok' ? 'CircleCheck' : d.tone === 'offline' ? 'WifiOff' : 'TriangleAlert'} size={14} />
      {d.statusText}
    </span>
  )
}
function FloorRoom({ room, items, active, choose, category, utility }) {
  const problem = items.find((d) => d.event?.loc?.dev === d.id) || items.find(floorAbnormal),
    n = items.length
  const tone = problem?.tone || (n ? 'ok' : 'empty-room')
  let text = n + ' 台设备正常'
  if (!n) text = ''
  else if (problem)
    text =
      problem.id === 'P1-ENV1' && problem.event
        ? '室温 ' + problem.event.metric.value + ' · 过高'
        : problem.short + ' · ' + problem.statusText
  else if (category !== 'all' && n === 1) text = items[0].short + '正常'
  else if (category !== 'all') text = n + ' 台正常'
  return (
    <button
      type="button"
      className={'fl-room ' + tone + (active ? ' chosen' : '')}
      aria-pressed={active}
      data-room={room.id}
      onClick={choose}
      disabled={!n}
      title={n ? '查看' + room.label + '的设备' : '当前分类没有设备'}
    >
      <span className="fl-room-name">
        {room.no && <b>{room.no}</b>}
        {room.no ? room.name : room.label}
      </span>
      <FloorIllustration room={room} />
      <span className="fl-room-state">
        {n > 0 && (
          <>
            <Icon
              name={problem ? (problem.tone === 'offline' ? 'WifiOff' : 'TriangleAlert') : 'CircleCheck'}
              size={14}
            />
            {text}
          </>
        )}
      </span>
      {utility && (
        <span className="fl-util-items">
          {items.map((d) => (
            <span key={d.id} className={d.tone}>
              <Icon name={d.icon} size={15} />
              {d.brief}
            </span>
          ))}
        </span>
      )}
      <span className="fl-window" />
      <span className="fl-sill" />
    </button>
  )
}
function FloorInfo({ item, show, active }) {
  return (
    <button type="button" className={'fl-info-row' + (active ? ' active' : '')} data-device={item.id} onClick={show}>
      <span className={'fl-type ' + item.tone}>
        <Icon name={item.icon} size={17} />
      </span>
      <span>{item.brief}</span>
      <FloorStatus d={item} />
      <Icon name="ChevronRight" size={15} />
    </button>
  )
}
export default function FloorOverview({ b, floor, devId }) {
  const state = useStore(),
    plan = useMemo(() => getFloorPlan(b.id, floor), [b.id, floor])
  const events = activeEvents(state).filter((e) => e.loc?.b === b.id && e.loc?.f === floor)
  const devices = plan.devices.map((d) => floorDevice(d, state, events))
  const utility = !plan.corridorH
  // 普通楼层按房号分组，专用站房的设备可能使用房间简称。
  const rooms = plan.rooms.map((r) => ({
    ...r,
    items: devices.filter((d) => d.room === r.label || (!r.no && d.room === r.name)),
  }))
  const publicArea = {
    id: 'common',
    name: '公共区域',
    label: '公共区域',
    items: devices.filter((d) => !rooms.some((r) => r.items.includes(d))).sort((a, b) => a.x - b.x),
  }
  const sections = publicArea.items.length ? [...rooms, publicArea] : rooms
  const owner = (d) => sections.find((r) => r.items.includes(d))
  const [mode, changeMode] = useState('map'),
    [category, filter] = useState('all'),
    [query, search] = useState('')
  const [selection, select] = useState(devId || ''),
    [place, focus] = useState(b.id === 'B3' && floor === 4 ? 'B3-402' : ''),
    [showIssues, issueOnly] = useState(false)
  const side = useRef(null)
  const matches = (d, c) => c === 'all' || floorTypes.find((t) => t[0] === c)?.[2].includes(d.type)
  const visible = (d) => matches(d, category) && (!showIssues || floorAbnormal(d))
  const areaTitle = (d) => (owner(d)?.id === 'common' ? d.room : owner(d)?.label || d.room)
  const includesText = (d) =>
    !query.trim() ||
    [
      d.brief,
      d.name,
      d.id,
      areaTitle(d),
      d.id.startsWith('E1-') || d.id.startsWith('P1-HV') ? '' : DEVICE_TYPES[d.type].name,
      d.statusText,
      d.event?.title,
    ]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  const severity = (d) => (d.event?.loc?.dev === d.id ? 2 : floorAbnormal(d) ? 1 : 0)
  const list = devices
    .filter((d) => visible(d) && (mode !== 'list' || includesText(d)))
    .sort((a, b) => severity(b) - severity(a))
  const current = list.find((d) => d.id === selection)
  const selected =
    owner(current) || sections.find((r) => r.id === place && r.items.some((d) => list.includes(d))) || owner(list[0])
  const affected = devices.filter(floorAbnormal),
    primary = events[0],
    offline = devices.filter((d) => d.st === 'offline').length
  const showDevice = (d) => {
    focus(owner(d).id)
    select(d.id)
  }
  const selectRoom = (r) => {
    focus(r.id)
    select('')
  }
  const changeFilter = (c) => {
    filter(c)
    select('')
    focus('')
    issueOnly(false)
    search('')
  }
  const reset = () => changeFilter('all')
  useEffect(() => {
    if (!affected.length && showIssues) issueOnly(false)
  }, [affected.length, showIssues])
  const pickAlert = (e) => {
    reset()
    const source = devices.find((d) => d.id === e.loc.dev)
    if (source) showDevice(source)
  }
  useEffect(() => {
    if (side.current) side.current.scrollTop = 0
  }, [selection, place, category, mode, showIssues])
  const table = mode === 'list',
    isCommon = selected?.id === 'common'

  const floorLink = (f) => go('#/twin/' + b.id + '/' + f)
  const [alertName, alertDesc] = primary ? floorDescribe(primary) : []
  const row = (arr) => (
    <div className="fl-room-row" style={{ '--cols': arr.length }}>
      {arr.map((r) => (
        <FloorRoom
          key={r.id}
          room={r}
          items={r.items.filter(visible)}
          active={selected === r}
          choose={() => selectRoom(r)}
          category={category}
          utility={utility}
        />
      ))}
    </div>
  )
  return (
    <div className="floor-overview">
      <section className="card fl-main">
        <header className="fl-toolbar">
          <h2>
            {b.name}
            {b.floors > 1 ? ' · ' + floor + ' 层' : ''}
          </h2>
          {b.floors > 1 && (
            <div className="fl-floor-select">
              <button title="下一层" aria-label="下一层" disabled={floor === 1} onClick={() => floorLink(floor - 1)}>
                <Icon name="ChevronDown" size={16} />
              </button>
              <select aria-label="切换楼层" value={floor} onChange={(e) => floorLink(Number(e.target.value))}>
                {Array.from({ length: b.floors }, (_, idx) => (
                  <option key={idx} value={idx + 1}>
                    {idx + 1}F
                  </option>
                ))}
              </select>
              <button
                title="上一层"
                aria-label="上一层"
                disabled={floor === b.floors}
                onClick={() => floorLink(floor + 1)}
              >
                <Icon name="ChevronUp" size={16} />
              </button>
            </div>
          )}
          <span className="fl-totals">
            {rooms.length} 个房间 · {devices.length} 台设备
          </span>
          <div className="seg fl-views">
            {[
              ['map', 'PanelsTopLeft', '房间分布'],
              ['list', 'List', '设备清单'],
            ].map(([v, icon, label]) => (
              <button
                key={v}
                aria-pressed={mode === v}
                className={mode === v ? 'on' : ''}
                onClick={() => {
                  changeMode(v)
                  search('')
                }}
              >
                <Icon name={icon} size={15} />
                {label}
              </button>
            ))}
          </div>
        </header>
        {primary ? (
          <div className={'fl-notice ' + (primary.level === '紧急' ? 'critical' : '')}>
            <div className="fl-notice-icon">
              <Icon name="TriangleAlert" size={22} />
            </div>
            <div>
              <strong>{alertName}</strong>
              <div>{alertDesc}</div>
            </div>
            <button className="fl-target" onClick={() => pickAlert(primary)}>
              <Icon name="LocateFixed" size={16} />
              定位设备
            </button>
            <button className="fl-open" onClick={() => go('#/events/' + primary.id)}>
              查看事件
              <Icon name="ChevronRight" size={15} />
            </button>
          </div>
        ) : (
          <div className="fl-quiet">
            <Icon name={affected.length ? 'Info' : 'CircleCheck'} size={18} />
            {affected.length ? '本层有设备状态异常' : '本层设备运行正常'}
            <span>
              {devices.length - offline} 台在线　{offline} 台离线
            </span>
          </div>
        )}
        <div className="fl-filter">
          {floorTypes.map(([v, label]) => {
            const count = devices.filter((d) => matches(d, v)).length
            return (
              count > 0 && (
                <button
                  key={v}
                  className={category === v && !showIssues ? 'active' : ''}
                  aria-label={label}
                  aria-pressed={category === v && !showIssues}
                  onClick={() => changeFilter(v)}
                >
                  {label}
                  <span>{count}</span>
                </button>
              )
            )
          })}
          {affected.length > 0 && (
            <button
              className={'fl-issues' + (showIssues ? ' active' : '')}
              aria-pressed={showIssues}
              onClick={() => {
                reset()
                issueOnly(!showIssues)
              }}
            >
              <Icon name={showIssues ? 'SquareCheck' : 'Square'} size={16} />
              仅看告警相关设备<span>{affected.length}</span>
            </button>
          )}
        </div>
        {table ? (
          <div className="fl-list">
            <div className="fl-search">
              <Icon name="Search" size={16} />
              <input
                aria-label="搜索设备"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  select('')
                  focus('')
                }}
                placeholder="搜索房间、设备名称或编号"
              />
              {query && (
                <button aria-label="清除搜索" onClick={() => search('')}>
                  <Icon name="X" size={15} />
                </button>
              )}
              <span>共 {list.length} 台</span>
            </div>
            <div className="fl-scroll">
              <table>
                <thead>
                  <tr>
                    {['设备名称', '所在位置', '设备编号', '状态', '操作'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.map((d) => (
                    <tr key={d.id} className={current === d ? 'selected' : ''} onClick={() => showDevice(d)}>
                      <td>
                        <span className="fl-table-name">
                          <Icon name={d.icon} size={16} />
                          {d.brief}
                        </span>
                      </td>
                      <td>{areaTitle(d)}</td>
                      <td>{d.id}</td>
                      <td>
                        <FloorStatus d={d} />
                      </td>
                      <td>
                        <button data-device={d.id} aria-label={'查看' + d.name}>
                          详情
                          <Icon name="ChevronRight" size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!list.length && (
                <div className="fl-none">
                  没有匹配的设备
                  <button className="btn sm" onClick={reset}>
                    清除筛选
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className={'fl-plan' + (utility ? ' utility' : '')}>
              {row(utility ? rooms : rooms.filter((r) => r.y < plan.corridorY))}
              {!!publicArea.items.length && (
                <div className={'fl-common' + (isCommon ? ' chosen' : '')}>
                  <button
                    className="fl-common-label"
                    disabled={!publicArea.items.some(visible)}
                    onClick={() => selectRoom(publicArea)}
                  >
                    <Icon name="Waypoints" size={16} />
                    公共区域
                  </button>
                  <div className="fl-common-row">
                    {publicArea.items.filter(visible).map((d) => (
                      <button
                        key={d.id}
                        data-device={d.id}
                        className={d.tone + (current === d ? ' active' : '')}
                        onClick={() => showDevice(d)}
                        title={d.name + ' · ' + d.statusText}
                      >
                        <Icon name={d.icon} size={16} />
                        {d.type === 'cam' ? '摄像机 ' + d.id.slice(-1) : d.type === 'door' ? '东门门禁' : '分项电表'}
                        {floorAbnormal(d) && <em>{d.statusText}</em>}
                      </button>
                    ))}
                    {!publicArea.items.some(visible) && <span>公共区域无匹配设备</span>}
                  </div>
                </div>
              )}
              {!utility && row(rooms.filter((r) => r.y > plan.corridorY))}
            </div>
            <div className="fl-hint">
              <Icon name="MousePointerClick" size={16} />
              选择房间，再点击右侧设备查看详情
              <span>
                {b.name} · {b.floors === 1 ? '室内' : floor + 'F'}
              </span>
            </div>
          </>
        )}
      </section>
      <aside className="fl-side" ref={side}>
        {current ? (
          <div className="fl-detail">
            <div className="fl-back">
              <button onClick={() => select('')}>
                <Icon name="ChevronLeft" size={16} />
                {isCommon ? '公共区域' : selected.label}
              </button>
              <span>设备详情</span>
            </div>
            {current.event && (
              <div className={'fl-context ' + current.tone}>
                <Icon name="Info" size={15} />
                {current.event.id === floorAlertKey.ahu
                  ? '进风过滤器疑似堵塞，请核查维护工单'
                  : current.event.id === floorAlertKey.fire
                    ? '关联风险预警，烟感尚未报警'
                    : current.event.title + ' · ' + current.event.metric.value}
              </div>
            )}
            <FloorDevicePanel key={current.id} d={current} building={b} floor={floor} getReadings={floorReadings} />
          </div>
        ) : selected ? (
          <div className="card fl-selected">
            <header>
              <div>
                <span>{isCommon ? '公共区域' : '当前房间'}</span>
                <h3>{isCommon ? '走廊、东门与强电井' : selected.label}</h3>
              </div>
              <span className="fl-count">{selected.items.filter((d) => list.includes(d)).length} 台设备</span>
            </header>
            <div className="fl-info-list">
              {selected.items
                .filter((d) => list.includes(d))
                .map((d) => (
                  <FloorInfo key={d.id} item={d} show={() => showDevice(d)} />
                ))}
            </div>
          </div>
        ) : (
          <div className="card fl-none">当前没有可查看的设备</div>
        )}
        {events
          .filter((e) => e !== primary)
          .map((e) => (
            <button key={e.id} className="fl-other" onClick={() => go('#/events/' + e.id)}>
              {e.title}
              <Icon name="ChevronRight" size={15} />
            </button>
          ))}
        {current?.type !== 'cam' && <ParkFloorVideo b={b} floor={floor} roomId={selected?.id} />}
      </aside>
    </div>
  )
}
