// P11 通行管理。地址 #/access/records 打开通行记录，#/access/bookings 打开访客台账，刷新后还在。
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  accessHourly, accessSummary, bookingCounts, listBookings, listRecords, parkingSpaces, searchAccess,
} from '../../api/access'
import { subscribe } from '../../api/push'
import { go, toast } from '../../bus'
import Chart, { C, grad } from '../../components/Chart'
import Icon from '../../components/Icon'
import { Card, Empty, Pager, Seg } from '../../components/base'
import { dateTime, num } from '../../format'
import { useSession } from '../../session'
import { ApproveDialog, BookingDetail, BookingForm, BookingsModal, QrModal, RejectDialog, STATUSES } from './bookings'
import { RecordModal, RecordsModal } from './records'
import { Loaded, Tag, hhmm, plate, range, today, useData, who } from './shared'
import './access.css'

export const meta = { page: 'access', tab: 'overview', name: '通行管理', order: 10, need: 'access:view' }

const openRecords = (q) => go('#/access/records?' + new URLSearchParams({ date: today(), ...q }))

/** 有人过闸或预约变了就刷新。最多 3 秒一次，切到后台先记着，回来再刷 */
function useLive() {
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let timer = null
    let dirty = false
    const refresh = () => {
      timer = null
      dirty = document.hidden
      if (!dirty) setTurn((n) => n + 1)
    }
    const onVisible = () => dirty && !document.hidden && refresh()
    const off = subscribe('parking', () => (timer ??= setTimeout(refresh, 3000)), refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  return [turn, useCallback(() => setTurn((n) => n + 1), [])]
}

export default function Access({ params }) {
  const { user } = useSession()
  // 只能看来访自己的人，不显示全园区的数。后端同样会拦
  const own = ['VISITOR_APPROVER', 'MAINTAINER'].includes(user.roleCode)
  const [turn, refresh] = useLive()
  const [booking, setBooking] = useState(null)
  const [record, setRecord] = useState(null)
  const [dialog, setDialog] = useState(null) // { type: 'form' | 'approve' | 'reject', booking }
  const [qr, setQr] = useState(null)
  const close = () => go('#/access')
  const changed = (b, message) => {
    setDialog(null)
    toast(message, 'success')
    if (b.qrCodeUrl) setQr(b)
    refresh()
  }
  return (
    <div className={'page access-page' + (own ? ' own' : '')}>
      {!own && <Summary turn={turn} />}
      <div className="access-top">
        {!own && <Trend turn={turn} />}
        {!own && <Parking turn={turn} />}
        <Visitors turn={turn} onOpen={setBooking} onDialog={setDialog} />
      </div>
      <div className="access-bottom">
        <Search turn={turn} />
        <Latest turn={turn} onPick={setRecord} />
      </div>
      {params[0] === 'records' && <RecordsModal onPick={setRecord} onClose={close} />}
      {params[0] === 'bookings' && <BookingsModal turn={turn} onPick={setBooking} onClose={close} />}
      {record && <RecordModal record={record} onClose={() => setRecord(null)} />}
      {booking && <BookingDetail id={booking} turn={turn} onQr={setQr} onChanged={refresh} onClose={() => setBooking(null)} />}
      {dialog?.type === 'form' && <BookingForm onClose={() => setDialog(null)} onSaved={(b) => changed(b, '已提交，等受访人审批')} />}
      {dialog?.type === 'approve' && <ApproveDialog booking={dialog.booking} onClose={() => setDialog(null)} onDone={(b) => changed(b, '已通过')} />}
      {dialog?.type === 'reject' && <RejectDialog booking={dialog.booking} onClose={() => setDialog(null)} onDone={(b) => changed(b, '已拒绝')} />}
      {qr && <QrModal booking={qr} onClose={() => setQr(null)} />}
    </div>
  )
}

function Summary({ turn }) {
  const sum = useData(accessSummary, [turn])
  const d = sum.data || {}
  const has = d.peopleInPark != null
  const cars = d.carsInPark != null
  const items = [
    ['Users', '#5cc6ff,#2f86e8', '在园人数', d.peopleInPark, '人', has && `员工 ${num(d.employeeInPark)} · 访客 ${num(d.visitorInPark)}`],
    ['ScanFace', '#3fd3a0,#0a9f7c', '今日入园人次', d.peopleInCount, '次', has && `离园 ${num(d.peopleOutCount)}`,
      () => openRecords({ subject: 'PERSON', direction: 'IN', result: 'PASSED,ALARM' })],
    ['UserCheck', '#a48bff,#6b5ce7', '今日访客', d.visitorTodayCount, '人', null, () => go('#/access/bookings?date=' + today())],
    ['Car', '#6aa8ff,#3c6fe8', '在场车辆', d.carsInPark, '辆', cars && `入场 ${num(d.carInCount)} · 离场 ${num(d.carOutCount)}`,
      () => openRecords({ subject: 'VEHICLE' })],
    ['ParkingSquare', '#3fd3c0,#0a8f80', '剩余车位', d.spaceFree, '个', d.spaceTotal && `共 ${num(d.spaceTotal)} 个`],
    ['BatteryCharging', '#ffc96b,#f59e0b', '空闲充电车位', d.chargerFree, '个', d.chargerTotal && `共 ${num(d.chargerTotal)} 个`],
  ]
  if (sum.error) return <Card><Loaded from={sum} /></Card>
  return (
    <div className="kpis">
      {items.map(([icon, colors, label, value, unit, sub, onClick]) => (
        <button key={label} type="button" className="card kpi access-kpi" disabled={!onClick} onClick={onClick}>
          <div className="ic" style={{ background: `linear-gradient(135deg,${colors})` }}><Icon name={icon} size={27} /></div>
          <div className="grow">
            <div className="lb">{label}</div>
            <div className="v num">{num(value)}<small>{unit}</small></div>
            <div className="s">{sub || '\u00a0'}</div>
          </div>
        </button>
      ))}
    </div>
  )
}

function Trend({ turn }) {
  const hourly = useData((signal) => accessHourly({ subjectType: 'PERSON' }, signal), [turn])
  const d = hourly.data
  const option = useMemo(() => {
    if (!d) return null
    const at = (list, time, value) => {
      const out = Array(24).fill(null)
      list?.forEach((x) => (out[+hhmm(x[time]).slice(0, 2)] = x[value]))
      return out
    }
    const bar = (name, value, color) => ({
      name, type: 'bar', barWidth: 7, data: at(d.items, 'hourStart', value), itemStyle: { color, borderRadius: 2 }, cursor: 'pointer',
    })
    return {
      grid: { left: 40, right: 10, top: 34, bottom: 22 },
      tooltip: C.tip,
      legend: { top: 0, right: 0, textStyle: { fontSize: 12 }, itemWidth: 10, itemHeight: 8 },
      xAxis: { type: 'category', data: Array.from({ length: 24 }, (_, i) => i + '时'), ...C.axis },
      yAxis: { type: 'value', ...C.axis, minInterval: 1, name: '人次' },
      series: [
        bar('入园', 'inCount', C.sg2),
        bar('离园', 'outCount', C.blue),
        ...(d.leaveForecast ? [{
          name: '预测离园', type: 'line', data: at(d.leaveForecast, 'time', 'forecastCount'), smooth: true, symbol: 'none',
          lineStyle: { color: C.purple, type: 'dashed', width: 2 }, areaStyle: { color: grad(C.purple, 0.12) },
        }] : []),
      ],
    }
  }, [d])
  const onClick = useCallback((p) => {
    if (p.seriesType === 'bar') {
      openRecords({ hour: p.dataIndex, subject: 'PERSON', direction: p.seriesName === '入园' ? 'IN' : 'OUT', result: 'PASSED,ALARM' })
    }
  }, [])
  return (
    <Card title="人员通行趋势" right={d && !d.leaveForecast && <span className="muted">离园暂无预测</span>} bodyStyle={{ overflow: 'hidden' }}>
      <Loaded from={hourly}>
        {(x) => (x.items.length || x.leaveForecast ? <Chart option={option} onClick={onClick} /> : <Empty />)}
      </Loaded>
    </Card>
  )
}

const isEv = (p) => p?.length === 8
const spaceTone = (s) => (s.status === 'RESERVED' ? 'kept' : s.status === 'FREE' ? 'free' : s.visitor ? 'visitor' : isEv(s.plateNo) ? 'ev' : 'used')

function Parking({ turn }) {
  const spaces = useData(parkingSpaces, [turn])
  const [picked, setPicked] = useState(null)
  const [zone, setZone] = useState(null)
  const zones = useMemo(() => [...new Set(spaces.data?.map((s) => s.zone))], [spaces.data])
  const now = zones.includes(zone) ? zone : zones[0]
  const list = spaces.data?.filter((s) => s.zone === now) || []
  const free = list.filter((s) => s.status === 'FREE').length
  const s = list.find((x) => x.id === picked)
  const uses = [...new Set(list.map((x) => x.usageTypeText))].join('、')
  return (
    <Card title="智慧停车" right={zones.length > 1 && <Seg items={zones.map((z) => [z, z + ' 区'])} value={now} onChange={setZone} />}>
      <Loaded from={spaces}>
        {(all) => !all.length ? <Empty /> : (
          <>
            <div className="row muted access-zone">
              <span>{uses}车位</span>
              <span style={{ marginLeft: 'auto' }}>空闲 <b className="num">{free}</b> / {list.length}</span>
            </div>
            <div className="sp-grid access-spaces">
              {list.map((x) => (
                <div key={x.id} role="button" aria-label={x.spaceNo + ' ' + x.statusText} title={`${x.spaceNo} ${x.statusText}`}
                  className={`${spaceTone(x)}${x.hasCharger ? ' ch' : ''}${x.id === picked ? ' on' : ''}`} onClick={() => setPicked(x.id)} />
              ))}
            </div>
            <div className="row access-legend">
              {[['free', '空闲'], ['used', '占用'], ['ev', '新能源'], ['visitor', '访客'], ['kept', '已预留'], ['charger', '有充电桩']].map(([k, t]) => (
                <span key={k}><i className={k} />{t}</span>
              ))}
            </div>
            {s && (
              <div className="access-note">
                <b>{s.spaceNo}</b>{' '}
                {[s.hasCharger && '有充电桩', s.statusText, s.plateNo && plate(s.plateNo), s.enteredAt && dateTime(s.enteredAt) + ' 入场']
                  .filter(Boolean).join(' · ')}
              </div>
            )}
          </>
        )}
      </Loaded>
    </Card>
  )
}

function Visitors({ turn, onOpen, onDialog }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const day = range(today())
  const counts = useData((signal) => bookingCounts(day, signal), [turn])
  const list = useData((signal) => listBookings({ ...day, status, page, pageSize: 20, sort: 'todo' }, signal), [turn, status, page])
  const by = counts.data?.byStatus || {}
  const pick = (s) => {
    setStatus(s)
    setPage(1)
  }
  return (
    <Card title="访客管理" right={
      <>
        <button className="btn sm" onClick={() => go('#/access/bookings')}>台账</button>
        <button className="btn sm pri" onClick={() => onDialog({ type: 'form' })}><Icon name="Plus" size={13} />新增预约</button>
      </>
    }>
      <div className="row access-chips">
        {[['', '今日全部', counts.data?.total], ...STATUSES.map(([k, t]) => [k, t, by[k]])]
          .filter(([k, , n]) => !k || n || status === k || k === 'PENDING')
          .map(([k, t, n]) => (
            <button key={k} className={'tag ' + (status === k ? 'green' : 'gray')} onClick={() => pick(k)}>{t} {num(n)}</button>
          ))}
      </div>
      <Loaded from={list}>
        {(d) => (
          <>
            {d.items.map((b) => (
              <div key={b.id} className="row access-visitor">
                <div className="avatar">{b.visitorName[0]}</div>
                <div className="grow">
                  <b>{b.visitorName}</b> <span className="muted">{b.company}</span>
                  <div className="muted">
                    {[hhmm(b.visitStart), '受访人 ' + b.hostName, b.reason, b.plateNo && plate(b.plateNo)].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {b.status !== 'PENDING' && <Tag code={b.status} text={b.statusText} />}
                {b.allowedActions.includes('REJECT') && (
                  <button className="btn sm" onClick={() => onDialog({ type: 'reject', booking: b })}>拒绝</button>
                )}
                {b.allowedActions.includes('APPROVE') ? (
                  <button className="btn sm pri" onClick={() => onDialog({ type: 'approve', booking: b })}>通过</button>
                ) : (
                  <button className="btn sm" onClick={() => onOpen(b.id)}>详情</button>
                )}
              </div>
            ))}
            {!d.items.length && <Empty text="今天没有访客预约" />}
            {d.total > 20 && <Pager compact pg={{ page, size: 20, total: d.total, pages: Math.ceil(d.total / 20), setPage }} />}
          </>
        )}
      </Loaded>
    </Card>
  )
}

function Search({ turn }) {
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)
  const found = useData((signal) => (q ? searchAccess(q, signal) : Promise.resolve(null)), [q, turn])
  const recent = useData((signal) => listRecords({ visitorOnly: true, subjectType: 'PERSON', pageSize: 5, ...range(today()) }, signal), [turn])
  const rows = found.data && [
    ...found.data.people.map((p) => ({
      key: 'p' + (p.personId || 'b' + p.bookingId), icon: 'User', name: p.name, note: [p.kindText, p.departmentName].filter(Boolean).join(' · '),
      inPark: p.inPark, last: p.lastPassedAt ? `${dateTime(p.lastPassedAt)} ${p.lastGateName}` : '没有通行记录',
      filter: p.personId ? { personId: p.personId, subjectType: 'PERSON' } : { bookingId: p.bookingId },
    })),
    ...found.data.vehicles.map((v) => ({
      key: 'v' + v.plateNo, icon: 'Car', name: plate(v.plateNo), note: v.ownerName ? '车主 ' + v.ownerName : '未登记车主', inPark: v.inPark,
      last: v.inPark ? `${dateTime(v.enteredAt)} 入场${v.spaceNo ? ' · 车位 ' + v.spaceNo : ''}` : '不在场', filter: { plateNo: v.plateNo },
    })),
  ]
  const now = rows?.find((r) => r.key === picked) || rows?.[0]
  const search = (text) => {
    setInput(text)
    setPicked(null)
    setQ(text.trim())
  }
  return (
    <Card title="人车检索">
      <form className="row access-search" onSubmit={(e) => {
        e.preventDefault()
        search(input)
      }}>
        <Icon name="Search" size={16} color="#0a8f80" />
        <input value={input} aria-label="姓名或车牌" placeholder="输入姓名或车牌" maxLength={40}
          onChange={(e) => (e.target.value ? setInput(e.target.value) : search(''))} />
        <button className="btn pri" disabled={!input.trim()}>检索</button>
      </form>
      {q ? (
        <Loaded from={{ ...found, data: rows }}>
          {(list) => (
            <>
              {!list.length && <Empty text="没有找到" />}
              {list.map((r) => (
                <Fragment key={r.key}>
                <button type="button" className={'access-found' + (now === r ? ' on' : '')} onClick={() => setPicked(r.key)}>
                  <Icon name={r.icon} size={16} />
                  <b>{r.name}</b>
                  <span className="muted">{r.note}</span>
                  <span className="muted">{r.last}</span>
                  <span className={'tag ' + (r.inPark ? 'green' : 'gray')}>{r.inPark ? '在园' : '不在园'}</span>
                </button>
                {now === r && <Trail filter={r.filter} turn={turn} />}
                </Fragment>
              ))}
            </>
          )}
        </Loaded>
      ) : (
        <>
          <h4 className="access-h4">今日访客通行</h4>
          <Loaded from={recent}>
            {(d) => d.items.length ? d.items.map((r) => (
              <button type="button" key={r.id} className="access-found" onClick={() => search(r.name)}>
                <span className="num">{dateTime(r.passedAt).slice(11)}</span>
                <b>{r.name}</b>
                <span>{r.gateName}</span>
                <span />
                <span className={'tag ' + (r.direction === 'IN' ? 'green' : 'gray')}>{r.directionText}</span>
              </button>
            )) : <Empty />}
          </Loaded>
        </>
      )}
    </Card>
  )
}

/** 最近 6 次过闸，从早到晚 */
function Trail({ filter, turn }) {
  const records = useData((signal) => listRecords({ ...filter, pageSize: 6 }, signal), [turn])
  return (
    <Loaded from={records}>
      {(d) => (
        <div className="row access-trail">
          {[...d.items].reverse().map((r) => (
            <div key={r.id}>
              <i><Icon name={r.subjectType === 'VEHICLE' ? 'Car' : 'ScanFace'} size={17} /></i>
              <span className="num">{dateTime(r.passedAt).slice(5, 16)}</span>
              <b>{r.gateName}</b>
              <span className="muted">{r.directionText} · {r.result === 'PASSED' ? r.methodText : r.resultText}</span>
            </div>
          ))}
        </div>
      )}
    </Loaded>
  )
}

function Latest({ turn, onPick }) {
  const list = useData((signal) => listRecords({ pageSize: 20 }, signal), [turn])
  return (
    <Card title="出入口通行记录" bodyStyle={{ paddingTop: 0 }} right={
      <button className="btn sm" onClick={() => openRecords()}><Icon name="History" size={13} />历史记录</button>
    }>
      <Loaded from={list}>
        {(d) => (
          <>
            <table className="tbl">
              <thead><tr><th>时间</th><th>出入口</th><th>对象</th><th>方式</th><th>结果</th></tr></thead>
              <tbody>
                {d.items.map((r) => (
                  <tr key={r.id} className="hov" onClick={() => onPick(r)}>
                    <td className="num">{dateTime(r.passedAt).slice(5)}</td>
                    <td>{r.gateName} <span className="muted">{r.directionText}</span></td>
                    <td>{who(r)}</td>
                    <td>{r.methodText}</td>
                    <td><Tag code={r.result} text={r.resultText} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!d.items.length && <Empty />}
          </>
        )}
      </Loaded>
    </Card>
  )
}
