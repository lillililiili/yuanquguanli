import { useLayoutEffect, useRef, useState } from 'react'
import { Card, Seg, usePaged, Pager, SearchBox, Sel, Loading, FilterBar, downloadCSV } from './common'
import { downloadReport } from './EventDetail'
import Icon from './Icon'
import { STAFF } from '../data/park'
import { dayOf, histOrders, histEvents } from '../data/history'
import { actions, go, toast, STEPS, SIM_DATE } from '../store'
import '../orders.css'

const equipment = {
  'EV-1214-015': {
    icon: 'BatteryCharging',
    tone: 'blue',
    device: 'UPS 蓄电池组',
    kind: '故障检修',
    finding: '机房 UPS 巡检发现部分电池内阻偏高，可能缩短备用供电时间。',
    repair: '电气运维人员复测电池内阻，更换异常电池并检查连接端子。',
    check: '复测内阻恢复正常，UPS 自检通过，备用供电状态正常。',
  },
  'EV-1214-009': {
    icon: 'ArrowUpDown',
    tone: 'violet',
    device: '2 号电梯',
    kind: '应急检修',
    name: '2 号电梯运行检查',
    finding: '综合办公楼 2 号电梯触发困人预警，需核实轿厢情况并检查电梯运行状态。',
    repair: '值班人员确认乘客安全后，联系电梯维保人员检查门锁和停层记录。',
    check: '维保人员完成空载试运行，开关门和平层正常，预警解除。',
  },
  'EV-1214-004': {
    icon: 'Thermometer',
    tone: 'amber',
    device: '储能舱温控系统',
    kind: '故障检修',
    finding: '储能舱温度持续偏高，在线监测系统发出温度告警。',
    repair: '暖通运维人员检查舱内温控系统，清理回风口并恢复正常送风。',
    check: '舱内温度回到正常范围，监测系统未再报告温度异常。',
  },
  'EV-1214-027': { icon: 'DoorOpen', tone: 'blue', device: '东门门禁终端', kind: '故障检修' },
  'EV-1214-033': { icon: 'Fan', device: 'AHU-3 空调机组', kind: '预测性维护' },
}

const owners = new Map(STAFF.map((person) => [person.id, person]))
const taskTypes = ['全部类型', '事件处置', '预测性维护', '计划保养', '巡检']
const plannedCategories = new Set(['设备', '电气', '暖通'])
const isToday = (order) => order.created.startsWith(SIM_DATE)
const duration = (minutes) => (minutes == null ? '—' : minutes + ' 分钟')

function eventStatus(event) {
  if (event.archived) return '已完成'
  if (event.step === 3) return { assigned: '待接单', accepted: '前往现场', arrived: '处置中' }[event.mobile] || '处置中'
  return ['待研判', '待通知', '待派单', '处置中', '待复核', '待归档'][event.step] || '处理中'
}

function eventOrder(event) {
  const preset = equipment[event.id] || {}
  const end = event.closedAt || event.timeline?.find((log) => log.step === 6)?.time
  const linkedId = event.workOrderId || event.linkage?.find((link) => link.key === 'order')?.result.match(/WO-[\d-]+/)?.[0]
  return {
    id: linkedId || event.id.replace(/^EV-/, 'WO-'),
    src: event.id,
    event,
    title: preset.name || event.title,
    place: event.place.replace('2# 电梯', '2 号电梯'),
    type: preset.kind === '预测性维护' ? preset.kind : '事件处置',
    device: event.loc?.dev || event.title,
    ...preset,
    assignee: event.assignee,
    status: eventStatus(event),
    created: SIM_DATE + ' ' + event.time,
    done: end ? SIM_DATE + ' ' + end : null,
    minutes: event.archived ? event.minutes : null,
  }
}

// 事件处理、历史记录和设备台账共用一份视图，列表、人员、导出和指标采用相同口径。
export function equipmentOrders(events, maintenanceOrders) {
  const sourceEvents = new Map(histEvents().map((event) => [event.id, event]))
  const live = events
    .filter(
      (event) =>
        event.cat === '设备' &&
        (event.archived || event.assignee || event.linkDone?.order || event.id === 'EV-1214-033'),
    )
    .map(eventOrder)
  const ledger = histOrders()
    .filter((order) => (order.src ? order.cat === '设备' : plannedCategories.has(order.cat)))
    .map((order) => maintenanceOrders[order.id] || order)
  const manual = Object.values(maintenanceOrders).filter((order) => order.deviceId)
  return [...live, ...ledger, ...manual]
    .map((order) => {
      const closed = order.status === '已关闭'
      const done = order.status === '已完成'
      const history = sourceEvents.get(order.src)
      const plan = !order.src
      const icon = order.cat === '暖通' ? 'Fan' : order.cat === '电气' ? 'Zap' : 'Wrench'
      const planDevice = order.deviceId || order.title.replace(/(日常巡检|季度保养|红外测温|更换|月检|巡检)$/, '')
      return {
        icon,
        tone: 'teal',
        kind: order.type,
        device: plan ? planDevice : order.title,
        ...order,
        completedAt: order.done,
        plan: plan ? order : null,
        history,
        closed,
        done,
        finished: closed || done,
        label: done ? '已闭环' : order.status,
        owner: owners.get(order.assignee),
        level: order.event?.level || history?.level,
      }
    })
    .sort((a, b) => Number(a.finished) - Number(b.finished) || b.created.localeCompare(a.created))
}

export function todaySummary(orders) {
  const today = orders.filter(isToday)
  const done = today.filter((order) => order.done)
  const timed = done.filter((order) => Number.isFinite(order.minutes))
  const average = timed.length
    ? Math.round((timed.reduce((sum, order) => sum + order.minutes, 0) / timed.length) * 10) / 10
    : '—'
  return { today, completed: done.length, average }
}

function OrderIcon({ order }) {
  return (
    <span className={'wo-symbol ' + order.tone} aria-hidden="true">
      <Icon name={order.icon} size={19} />
    </span>
  )
}

function OrderStatus({ order }) {
  return (
    <span className={'wo-state' + (order.closed ? ' closed' : order.done ? ' done' : '')}>
      <Icon name={order.finished ? 'CircleCheck' : 'Clock'} size={14} />
      {order.label}
    </span>
  )
}

export function MaintenanceTeam({ today }) {
  const team = STAFF.filter(
    (person) => person.role.endsWith('运维') || today.some((order) => order.assignee === person.id),
  )
  return (
    <Card title="运维人员" sub={'今日 · ' + team.length + ' 人'} className="wo-team">
      {team.map((person) => {
        const tasks = today.filter((order) => order.assignee === person.id)
        const current = tasks.filter((order) => !order.finished).length
        const role =
          person.role === '安保值守' && tasks.some((order) => order.src === 'EV-1214-027') ? '弱电巡检' : person.role
        return (
          <button
            key={person.id}
            className="wo-person"
            onClick={() => go('#/mobile/u:' + person.id)}
            title={'查看' + person.name + '的移动工作台'}
          >
            <span className="wo-avatar">{person.name[0]}</span>
            <span className="wo-pinfo">
              <strong>{person.name}</strong>
              <span>{role}</span>
              <small>
                <Icon name="Users" size={13} />
                {person.team}
              </small>
              <small>
                <Icon name="MapPin" size={13} />
                {person.pos}
              </small>
            </span>
            <span className="wo-workload">
              <span className={current ? 'busy' : ''}>{current ? current + ' 单处理中' : person.status}</span>
              <small>已闭环 {tasks.filter((order) => order.done).length} 单</small>
            </span>
          </button>
        )
      })}
    </Card>
  )
}

function exportOrders(orders) {
  const headers = ['工单号', '类型', '内容', '设备', '位置', '处置人', '状态', '创建', '完成', '用时(分钟)', '关联事件']
  const rows = orders.map((order) => [
    order.id,
    order.type,
    order.title,
    order.device,
    order.place,
    order.owner?.name || '',
    order.label,
    order.created,
    order.finished ? order.completedAt || '' : '',
    order.minutes ?? '',
    order.src || '',
  ])
  downloadCSV('工单列表.csv', [headers, ...rows])
  toast('已导出 ' + orders.length + ' 条设备工单', 'success')
}

const initialFilters = { range: '今日', type: '全部类型', state: '全部状态', query: '', tab: '全部' }

export default function WorkOrders({ orders, selectedId, onSelect }) {
  const [filters, setFilters] = useState(initialFilters)
  const { range, type, state, query, tab } = filters
  const keyword = query.trim().toLowerCase()
  const candidates = orders.filter((order) => {
    if (range === '今日' && !isToday(order)) return false
    if (range === '近 7 日' && order.created < dayOf(6)) return false
    if (type !== '全部类型' && order.type !== type) return false
    if (state !== '全部状态' && order.status !== state) return false
    return (
      !keyword ||
      [order.id, order.src, order.title, order.place, order.device, order.event?.title, order.owner?.name].some(
        (text) => text?.toLowerCase().includes(keyword),
      )
    )
  })
  const tabs = {
    全部: candidates,
    处理中: candidates.filter((order) => !order.finished),
    已闭环: candidates.filter((order) => order.done),
  }
  const list = tabs[tab]
  const pager = usePaged(list, 8)
  const opener = useRef(null)
  const update = (patch) => {
    setFilters({ ...filters, ...patch })
    pager.reset()
  }
  const open = (order, target) => {
    opener.current = target.querySelector('button')
    onSelect(order.id)
  }
  const close = () => {
    onSelect(null)
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true })
      opener.current = null
    })
  }
  const selected = orders.find((order) => order.id === selectedId)
  const index = list.findIndex((order) => order.id === selectedId)
  const navigate = (position) => {
    const order = list[position]
    if (!order) return
    const page = Math.floor(position / pager.size) + 1
    if (page !== pager.page) pager.setPage(page)
    onSelect(order.id)
  }
  return (
    <>
      <div className="wo-bar">
        <div className="wo-tabs" role="group" aria-label="按工单状态筛选">
          {Object.entries(tabs).map(([name, items]) => (
            <button key={name} aria-pressed={tab === name} onClick={() => update({ tab: name })}>
              {name} <span className="num">{items.length}</span>
            </button>
          ))}
        </div>
        <button className="btn sm" disabled={!list.length} onClick={() => exportOrders(list)}>
          <Icon name="Download" size={13} />
          导出
        </button>
      </div>
      <FilterBar>
        <Seg items={['今日', '近 7 日', '全部']} value={range} onChange={(value) => update({ range: value })} />
        <Sel label="工单类型" value={type} onChange={(value) => update({ type: value })} items={taskTypes} />
        <Sel
          label="工单状态"
          value={state}
          onChange={(value) => update({ state: value, tab: '全部' })}
          items={[
            '全部状态',
            '待研判',
            '待通知',
            '待派单',
            '待接单',
            '前往现场',
            '处置中',
            '处理中',
            '待复核',
            '待归档',
            '已完成',
            '已关闭',
          ]}
        />
        <SearchBox
          value={query}
          onChange={(value) => update({ query: value })}
          placeholder="工单号 / 内容 / 处置人"
          width={195}
        />
      </FilterBar>
      <Loading on={pager.loading}>
        <table className="wo-table" aria-label="设备运维工单">
          <thead>
            <tr>
              {['设备工单', '设备位置', '处置人', '创建时间', '闭环用时', '状态', '操作'].map((title) => (
                <th scope="col" key={title}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pager.rows.map((order) => (
              <tr
                key={order.id}
                data-ticket={order.src || order.id}
                data-order={order.id}
                onClick={(event) => open(order, event.currentTarget)}
                className={selectedId === order.id ? 'viewing' : ''}
              >
                <td>
                  <div className="wo-name">
                    <OrderIcon order={order} />
                    <div>
                      <strong>{order.title}</strong>
                      <small>
                        {order.id} · {order.type}
                      </small>
                    </div>
                  </div>
                </td>
                <td>{order.place}</td>
                <td>{order.owner?.name || '待派单'}</td>
                <td className="num">
                  {range !== '今日' && <small className="wo-date">{order.created.slice(5, 10)}</small>}
                  {order.created.slice(11)}
                </td>
                <td className="num">{duration(order.minutes)}</td>
                <td>
                  <OrderStatus order={order} />
                </td>
                <td>
                  <button className="wo-see" aria-haspopup="dialog" aria-label={'查看详情 · ' + order.title}>
                    查看详情
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && (
          <div className="wo-empty">
            <Icon name="Inbox" size={24} />
            <span>没有符合条件的设备工单</span>
            <button onClick={() => update({ ...initialFilters, range: '全部' })}>查看全部</button>
          </div>
        )}
      </Loading>
      <Pager pg={pager} sizes={[8, 20, 50]} />
      {selected && <OrderDialog order={selected} index={index} total={list.length} navigate={navigate} close={close} />}
    </>
  )
}

function OrderLog({ event }) {
  const links = (event.linkage || []).filter((link) => event.linkDone?.[link.key])
  return (
    <details className="wo-history">
      <summary>
        查看完整流程记录 <span>（{event.timeline.length + links.length} 条）</span>
        <Icon name="ChevronDown" size={16} />
      </summary>
      {event.timeline.map((log, index) => (
        <div key={index}>
          <time>{log.time}</time>
          <b>{STEPS[log.step]}</b>
          <span>
            {log.actor} · {log.text}
          </span>
        </div>
      ))}
      {!!links.length && <h4>系统联动</h4>}
      {links.map((link) => (
        <div key={link.key}>
          <time>{event.linkDone[link.key]}</time>
          <b>联动</b>
          <span>
            {link.sys} · {link.result}
          </span>
        </div>
      ))}
    </details>
  )
}

const progress = {
  待研判: '已发现设备异常，等待研判。',
  待通知: '研判已完成，待登记预警。',
  待派单: '预警已登记，等待安排处置人。',
  待接单: '工单已派发，等待接单。',
  前往现场: '已接单，正在前往现场。',
  处置中: '已到达现场，正在处置。',
  待复核: '现场处置完成，等待复核。',
  待归档: '复核通过，等待归档。',
}

function orderRecords(order) {
  const { event, history, plan } = order
  if (plan)
    return [
      ['工单内容', plan.title + ' · ' + (plan.deviceId || plan.place)],
      ['监测读数', plan.inspection?.readings],
      ['判断结果', plan.inspection?.finding],
      ['处置建议', plan.inspection?.next],
      ['接单时间', plan.accepted],
      ['最近催办', plan.reminded],
      ['完成情况', plan.feedback],
      ['当前进度', order.done ? '已完成' : order.label],
    ]
  return [
    [
      '异常情况',
      order.finding ||
        history?.title ||
        (event.step >= 1 ? event.analysis?.summary : event.timeline[0]?.text) ||
        order.title,
    ],
    ['现场处置', order.repair || history?.result || (event?.step >= 4 && event.handleResult)],
    ['复核结果', order.check || history?.review || (event?.step >= 5 && event.review)],
    ['维护建议', order.done && event?.knowledge],
    ['当前进度', !order.finished && progress[order.status]],
  ]
}

function OrderDialog({ order, index, total, navigate, close }) {
  const dialog = useRef(null)
  const body = useRef(null)
  const [feedback, setFeedback] = useState('')
  useLayoutEffect(() => {
    const element = dialog.current
    element.showModal()
    element.querySelector('.wo-head').focus({ preventScroll: true })
    return () => element.close()
  }, [])
  useLayoutEffect(() => {
    setFeedback('')
    body.current.scrollTop = 0
  }, [order.id])
  const { event, owner, history, plan, finished } = order
  const source = event?.source
  const rows = orderRecords(order).filter(([, value]) => value)
  const lastUpdate = [
    order.created.slice(11),
    event?.timeline.at(-1)?.time,
    ...Object.values(event?.linkDone || {}),
    plan?.accepted?.slice(11),
    plan?.reminded?.slice(11),
  ]
    .filter(Boolean)
    .sort()
    .at(-1)
  const origin = source?.model || history?.source || (order.deviceId ? '设备台账' : '计划任务')
  const mode = source?.mode?.replace(/^AI/, 'AI ') || (history ? (history.ai ? 'AI 识别' : '常规监测') : null)
  const showTime = (value) => (value && value !== '—' ? value.slice(11) : '未记录')
  const previous = index > 0
  const next = index >= 0 && index + 1 < total
  const onKey = (keyEvent) => {
    if (keyEvent.target.tagName === 'TEXTAREA' || keyEvent.altKey || keyEvent.metaKey || keyEvent.ctrlKey) return
    if (keyEvent.key === 'ArrowLeft' && previous) navigate(index - 1)
    if (keyEvent.key === 'ArrowRight' && next) navigate(index + 1)
  }
  const onBackdrop = (click) => {
    if (click.target !== dialog.current) return
    const bounds = click.target.getBoundingClientRect()
    if (
      click.clientX < bounds.left ||
      click.clientX > bounds.right ||
      click.clientY < bounds.top ||
      click.clientY > bounds.bottom
    )
      close()
  }
  return (
    <dialog
      className="wo-dialog"
      aria-labelledby="wo-title"
      ref={dialog}
      onCancel={(cancel) => {
        cancel.preventDefault()
        close()
      }}
      onClick={onBackdrop}
      onKeyDown={onKey}
    >
      <header tabIndex={-1} className="wo-head">
        <Icon name="ClipboardList" size={19} />
        <strong>工单详情</strong>
        <span className="wo-serial">{order.id}</span>
        <button className="wo-x" aria-label="关闭工单详情" onClick={close}>
          <Icon name="X" size={20} />
        </button>
      </header>
      <div className="wo-body" ref={body}>
        <div key={order.id}>
          <div className="wo-intro">
            <OrderIcon order={order} />
            <div className="grow">
              <div className="wo-title-line">
                <h2 id="wo-title" aria-live="polite">
                  {order.title}
                </h2>
                {order.level && !finished && event?.step < 4 && <span className={'tag l-' + order.level}>{order.level}</span>}
              </div>
              <div className="wo-location">
                <span>{order.kind}</span>
                <Icon name="MapPin" size={14} />
                {order.place}
              </div>
            </div>
            <OrderStatus order={order} />
          </div>
          <div className="wo-times">
            <div>
              <span>
                {order.created.slice(0, 10)} {plan ? '创建' : '发现'}
              </span>
              <strong>{showTime(order.created)}</strong>
            </div>
            <div className="wo-spent">
              <span>{order.done ? '闭环用时' : '当前环节'}</span>
              <strong>
                {order.done ? (
                  <>
                    {order.minutes ?? '—'}
                    <small> 分钟</small>
                  </>
                ) : (
                  order.label
                )}
              </strong>
            </div>
            <div>
              <span>{finished ? (order.closed ? '关闭时间' : '归档时间') : '最近更新'}</span>
              <strong>{finished ? showTime(order.completedAt) : lastUpdate}</strong>
            </div>
          </div>
          <dl className="wo-fields">
            <div>
              <dt>关联设备</dt>
              <dd>{order.device}</dd>
            </div>
            <div>
              <dt>处置人</dt>
              <dd>
                {owner ? (
                  <>
                    <b>{owner.name}</b> · {owner.role} <span>{owner.team}</span>
                  </>
                ) : (
                  '尚未派单'
                )}
              </dd>
            </div>
            <div>
              <dt>工单来源</dt>
              <dd>{origin}</dd>
            </div>
            {mode && (
              <div>
                <dt>发现方式</dt>
                <dd>
                  {mode}
                  {source?.conf != null && <span>置信度 {Math.round(source.conf * 100)}%</span>}
                </dd>
              </div>
            )}
            {event && event.title !== order.title && (
              <div>
                <dt>关联事件</dt>
                <dd>{event.title}</dd>
              </div>
            )}
            {order.src && (
              <div>
                <dt>事件编号</dt>
                <dd>{order.src}</dd>
              </div>
            )}
          </dl>
          <section className="wo-report">
            <div>
              <h3>处置记录</h3>
              <small>{rows.length} 项</small>
            </div>
            <ol>
              {rows.map(([name, value]) => (
                <li key={name}>
                  <b>{name}</b>
                  <span style={{overflowWrap:'anywhere'}}>{value}</span>
                </li>
              ))}
            </ol>
          </section>
          {plan && !finished && order.status === '处理中' && (
            <label style={{ display: 'block', marginTop: 14, fontWeight: 600 }}>
              维保反馈
              <textarea
                placeholder="填写维护措施与检查结果"
                value={feedback}
                onChange={event => setFeedback(event.target.value)}
                required
                maxLength={500}
                rows={3}
                style={{ width:'100%', resize:'vertical', border:'1px solid var(--line)', borderRadius:8, padding:10, marginTop:8, font:'inherit', fontWeight:400 }}
              />
            </label>
          )}
          {event?.feedbackPhoto && <div style={{marginTop:12}}><img src={event.feedbackPhoto} alt="现场反馈照片" style={{maxHeight:240,maxWidth:'100%',borderRadius:8}} /></div>}
          {event && event.timeline.length > 1 && <OrderLog event={event} />}
        </div>
      </div>
      <footer className="wo-foot">
        {index >= 0 && total > 1 && (
          <nav aria-label="切换工单">
            <button disabled={!previous} onClick={() => navigate(index - 1)}>
              <Icon name="ChevronLeft" size={16} />
              上一单
            </button>
            <span className="num">
              {index + 1} / {total}
            </span>
            <button disabled={!next} onClick={() => navigate(index + 1)}>
              下一单
              <Icon name="ChevronRight" size={16} />
            </button>
          </nav>
        )}
        <div className="wo-actions">
          {finished && event && (
            <button className="btn" onClick={() => downloadReport(event)}>
              <Icon name="Download" size={15} />
              导出报告
            </button>
          )}
          <button className={'btn ' + (finished ? 'pri' : '')} onClick={close}>
            关闭
          </button>
          {!finished && event && (
            <button
              className="btn pri"
              onClick={() => {
                close()
                go('#/events/' + event.id)
              }}
            >
              继续处置
              <Icon name="ArrowRight" size={15} />
            </button>
          )}
          {!finished && plan && (
            <>
              <button className="btn" onClick={() => actions.updateMaintenance(plan, 'remind')}>
                催办
              </button>
              {order.status === '待接单' ? (
                <button className="btn pri" onClick={() => actions.updateMaintenance(plan, 'accept')}>
                  确认接单
                </button>
              ) : (
                <button className="btn pri" disabled={!feedback.trim()} onClick={() => actions.updateMaintenance(plan, 'finish', feedback.trim())}>
                  完成维保
                </button>
              )}
            </>
          )}
        </div>
      </footer>
    </dialog>
  )
}
