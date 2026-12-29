import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import {
  Card,
  Kpi,
  AiBadge,
  Seg,
  Modal,
  usePaged,
  Pager,
  SearchBox,
  Sel,
  Loading,
  Empty,
  FilterBar,
  downloadCSV,
} from '../components/common'
import CameraView from '../components/CameraView'
import { CAMERAS } from '../data/park'
import Chart, { C, grad } from '../components/Chart'
import Icon from '../components/Icon'
import VisitPassage from '../components/VisitPassage'
import { visitFacts } from '../data/visits'
import { useStore, useTick, kpis, actions, toast, ui, SIM_DATE } from '../store'
import {
  accessAt,
  recommend,
  spaceName,
  fmt,
  FORECAST_OUT,
  FORECAST_COUT,
  LANE_PLATE,
  CHARGERS,
  isEv,
  visitorHistory,
  P_GATES,
  C_GATES,
} from '../data/access'

const normalizeQuery = (s) =>
  String(s || '')
    .toUpperCase()
    .replace(/[·.\s-]/g, '')
const GATES = ['全部出入口', ...P_GATES, ...new Set([...C_GATES.in, ...C_GATES.out])]

function camFor(rec) {
  if (!rec.car && rec.gate !== '主入口人行闸机') return null
  return CAMERAS.find((c) => c.id === (rec.car ? 'CAM-GT-02' : 'CAM-GT-01'))
}

export function RecordModal({ rec, onClose }) {
  const cam = camFor(rec)
  return (
    <Modal
      title={`通行记录 · ${rec.gate}`}
      icon="ScanFace"
      width={720}
      onClose={onClose}
      foot={
        <button className="btn pri" onClick={onClose}>
          关闭
        </button>
      }
    >
      {cam ? (
        <>
          <div className="passage-video" style={{ height: 300 }}>
            <CameraView cam={cam} preview label={`${cam.name} · 参考录像`} />
          </div>
          <p className="muted" style={{ margin: '8px 0' }}>
            画面仅供查看入口环境，与本次通行记录中的人员、车辆无关。
          </p>
        </>
      ) : (
        <div className="row" style={{ padding: '12px 14px', background: 'var(--sg-50)', borderRadius: 8, color: 'var(--t2)' }}>
          <Icon name="VideoOff" size={16} />
          {rec.gate}暂无对应录像，可查阅下方通行记录。
        </div>
      )}
      <div className="kv" style={{ marginTop: 12 }}>
        <span>记录编号</span>
        <span className="num">
          {SIM_DATE.replace(/-/g, '')}-{rec.k}
        </span>
        <span>时间</span>
        <span className="num">
          {SIM_DATE} {fmt(rec.t)}
        </span>
        <span>对象</span>
        <span>{rec.obj}</span>
        <span>方向</span>
        <span>{rec.dir === '出' ? '离园' : '入园'}</span>
        <span>识别方式</span>
        <span>{rec.way}</span>
        {rec.reason && <>
          <span>补登记人</span><span>{rec.operator}</span>
          <span>异常原因</span><span style={{ overflowWrap: 'anywhere' }}>{rec.reason}</span>
        </>}
        <span>身份 / 权限</span>
        <span>{rec.who}</span>
        {rec.space != null && (
          <>
            <span>车位</span>
            <span>
              {rec.dir === '入' ? '分配 ' : '释放 '}
              {spaceName(rec.space)}
            </span>
          </>
        )}
        <span>结果</span>
        <span style={{ color: rec.res === '通过' ? 'var(--sg-600)' : rec.res === '拒绝' ? '#e5484d' : '#d9731a' }}>
          {rec.res === '通过' ? '通过' : rec.res + '：' + rec.why}
        </span>
      </div>
    </Modal>
  )
}

function HistoryModal({ ac, init, onClose }) {
  const [gate, setGate] = useState('全部出入口')
  const [kind, setKind] = useState(init.kind || '全部对象')
  const [res, setRes] = useState('全部结果')
  const [dir, setDir] = useState(init?.dir || '全部方向')
  const [hour, setHour] = useState(init.hour ?? '全天')
  const [q, setQ] = useState(init.q || '')
  const [rec, setRec] = useState(null)
  const list = useMemo(
    () =>
      ac.recs
        .filter(
          (x) =>
            (gate === '全部出入口' || x.gate === gate) &&
            (kind === '全部对象' ||
              (kind === '车辆'
                ? x.car
                : kind === '有效人次'
                  ? !x.car && x.res !== '拒绝'
                  : kind === '访客'
                    ? x.kind === 'v'
                    : x.kind === 'p')) &&
            (res === '全部结果' || x.res === res) &&
            (dir === '全部方向' || (dir === '入园') === (x.dir === '入')) &&
            (hour === '全天' || Math.floor(x.t / 3600) === +String(hour).replace('时', '')) &&
            (!q || normalizeQuery(x.obj + x.who).includes(normalizeQuery(q))),
        )
        .reverse(),
    [ac, gate, kind, res, dir, hour, q],
  )
  const pg = usePaged(list, 15)
  return (
    <Modal title="出入口通行记录" icon="History" width={1080} onClose={onClose}>
      {rec && <RecordModal rec={rec} onClose={() => setRec(null)} />}
      <FilterBar
        right={
          <button
            className="btn sm"
            onClick={() => {
              downloadCSV(`通行记录_${SIM_DATE}.csv`, [
                ['时间', '出入口', '方向', '对象', '身份', '方式', '车位', '结果', '补登记人', '异常原因'],
                ...list.map((x) => [
                  fmt(x.t),
                  x.gate,
                  x.dir,
                  x.obj,
                  x.who,
                  x.way,
                  x.space != null ? spaceName(x.space) : '',
                  x.res,
                  x.operator || '',
                  x.reason || '',
                ]),
              ])
              toast(`已导出 ${list.length} 条通行记录`, 'success')
            }}
          >
            <Icon name="Download" size={13} />
            导出
          </button>
        }
      >
        <span className="muted" style={{ fontSize: 12.5 }}>
          {SIM_DATE}
        </span>
        <Sel
          value={hour}
          onChange={(v) => {
            setHour(v)
            pg.reset()
          }}
          items={['全天', ...Array.from({ length: 24 }, (_, i) => i + '时')]}
        />
        <Sel
          value={gate}
          onChange={(v) => {
            setGate(v)
            pg.reset()
          }}
          items={GATES}
        />
        <Sel
          value={kind}
          onChange={(v) => {
            setKind(v)
            pg.reset()
          }}
          items={['全部对象', '有效人次', '员工', '访客', '车辆']}
        />
        <Sel
          value={dir}
          onChange={(v) => {
            setDir(v)
            pg.reset()
          }}
          items={['全部方向', '入园', '离园']}
        />
        <Sel
          value={res}
          onChange={(v) => {
            setRes(v)
            pg.reset()
          }}
          items={['全部结果', '通过', '拒绝', '告警']}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v)
            pg.reset()
          }}
          placeholder="姓名 / 车牌 / 部门"
        />
      </FilterBar>
      <Loading on={pg.loading}>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>时间</th>
              <th>出入口</th>
              <th>方向</th>
              <th>对象</th>
              <th>身份 / 权限</th>
              <th>方式</th>
              <th>车位</th>
              <th>结果</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((x) => (
              <tr key={x.k} className="hov" onClick={() => setRec(x)}>
                <td className="num">{fmt(x.t)}</td>
                <td>{x.gate}</td>
                <td>{x.dir}</td>
                <td>{x.obj}</td>
                <td className="muted">{x.who}</td>
                <td>{x.way}</td>
                <td className="num">{x.space != null ? spaceName(x.space) : '—'}</td>
                <td>
                  <span className={'tag ' + x.cls}>{x.res}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty text="没有符合条件的记录" />}
      </Loading>
      <Pager pg={pg} sizes={[15, 30, 50, 100]} />
    </Modal>
  )
}

function VisitorModal({ visitors, facts, onClose }) {
  const [tab, setTab] = useState('today')
  const [st, setSt] = useState('全部状态')
  const [q, setQ] = useState('')
  const base = tab === 'today' ? visitors.map((v) => ({ ...v, date: SIM_DATE })) : visitorHistory()
  const list = base.filter(
    (v) =>
      (st === '全部状态' || v.status === st) &&
      (!q || normalizeQuery(v.name + v.org + v.host + v.car).includes(normalizeQuery(q))),
  )
  const pg = usePaged(list, 12)
  return (
    <Modal title="访客台账" icon="IdCard" width="min(1160px, 96vw)" onClose={onClose}>
      <FilterBar
        right={
          <button
            className="btn sm"
            onClick={() => {
              downloadCSV('访客台账.csv', [
                ['日期', '时间', '姓名', '单位', '受访人', '事由', '车牌', '状态', ...(tab === 'today' ? ['车辆状态', '临时通行权限'] : [])],
                ...list.map((v) => [
                  v.date, v.time, v.name, v.org, v.host, v.purpose, v.car, v.status,
                  ...(tab === 'today' ? [facts[v.id].vehicle, facts[v.id].access] : []),
                ]),
              ])
              toast(`已导出 ${list.length} 条访客记录`, 'success')
            }}
          >
            <Icon name="Download" size={13} />
            导出
          </button>
        }
      >
        <Seg
          items={[
            ['today', `今日预约 ${visitors.length}`],
            ['hist', '近 30 日'],
          ]}
          value={tab}
          onChange={(v) => {
            setTab(v)
            pg.reset()
          }}
        />
        <Sel
          value={st}
          onChange={(v) => {
            setSt(v)
            pg.reset()
          }}
          items={['全部状态', '待审批', '已审批', '已到访', '已离园', '未到访', '已拒绝']}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v)
            pg.reset()
          }}
          placeholder="姓名 / 单位 / 受访人 / 车牌"
          width={230}
        />
      </FilterBar>
      <Loading on={pg.loading}>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>日期</th>
              <th>预约时间</th>
              <th>访客</th>
              <th>单位</th>
              <th>受访人</th>
              <th>事由</th>
              <th>车牌</th>
              <th>状态</th>
              {tab === 'today' && <><th>车辆状态</th><th>临时权限</th></>}
              {tab === 'hist' && <th>停留</th>}
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((v) => (
              <tr key={v.id}>
                <td className="num">{v.date}</td>
                <td className="num">{v.time}</td>
                <td>
                  <b>{v.name}</b>
                </td>
                <td>{v.org}</td>
                <td>{v.host}</td>
                <td>{v.purpose}</td>
                <td className="num">{v.car || '—'}</td>
                <td>
                  <span
                    className={
                      'tag ' +
                      ({ 待审批: 'orange', 已审批: 'blue', 已到访: 'green', 已拒绝: 'red' }[v.status] || 'gray')
                    }
                  >
                    {v.status}
                  </span>
                </td>
                {tab === 'today' && <><td>{v.car ? facts[v.id].vehicle : '—'}</td><td>{facts[v.id].access}</td></>}
                {tab === 'hist' && <td>{v.stay}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty />}
      </Loading>
      <Pager pg={pg} sizes={[12, 30, 50]} />
    </Modal>
  )
}

export default function Access() {
  const s = useStore()
  const sec = useTick(1000)
  const k = kpis(s, sec)
  const ac = accessAt(s.access?.extras || [], sec)
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [form, setForm] = useState(false)
  const [zone, setZone] = useState(1)
  const [sp, setSp] = useState(null)
  const [rec, setRec] = useState(null)
  const [hist, setHist] = useState(null)
  const [vlist, setVlist] = useState(false)
  const [vf, setVf] = useState('全部')
  const [nv, setNv] = useState({ name: '', org: '', host: '', purpose: '', time: '', car: '' })
  const [confirm, setConfirm] = useState(null)
  const view = s.inDemo && s.demoView?.visitor ? s.demoView : null
  const lookup = s.inDemo ? s.demoView?.plate : null
  useLayoutEffect(() => {
    if (!lookup) return
    setQ(lookup)
    setQuery(lookup)
  }, [lookup])
  const [detailsId, setDetailsId] = useState(null)
  const [dismissedView, dismissView] = useState(null)
  const facts = useMemo(() => {
    const records = ac.recs.filter(r => r.vis)
    return Object.fromEntries(s.visitors.map(v => [v.id, visitFacts(v, records)]))
  }, [s.visitors, ac])
  const sceneVisit = facts[view?.visitor?.id]
  const entry = sceneVisit?.carIn
  const resultMode = view && view !== dismissedView && ['arrival', 'departure'].includes(view.panel) ? view.panel : null
  const selected = s.visitors.find(v => v.id === (resultMode ? view.visitor.id : detailsId))
  const guidedForm = view?.panel === 'booking'
  const guidedConfirm = confirm?.guided
  const guideMove = (delta) => ui.emit('demo:navigate', view, delta)
  useLayoutEffect(() => {
    if (!view) return
    const { panel, visitor } = view
    const prompt = panel === 'approval' ? { status: '已审批', label: '通过审批' } : null
    setDetailsId(null)
    dismissView(null)
    setForm(panel === 'booking')
    if (panel === 'booking') setNv(visitor)
    setConfirm(prompt ? { ...prompt, visitor, guided: true } : null)
    setVf(visitor.status || '全部')
    setVlist(false)
    setHist(panel === 'history' ? { q: visitor.name } : null)
    setRec(panel === 'record' ? entry : null)
    const plate = panel === 'search' || panel === 'record' ? visitor.car : ''
    setQ(plate)
    setQuery(plate)
    setSp(entry?.space ?? null)
    setZone(entry?.space != null ? Math.floor(entry.space / 160) : 1)
    // 仅在步骤切换时定位，避免时钟刷新打断操作。
    if (['trend', 'parked', 'released'].includes(panel)) {
      document.querySelector('.route-access .main')?.scrollTo(0, 0)
    }
    document.querySelectorAll('#acc-visitors .card-b, #acc-parking .card-b, #acc-records .card-b')
      .forEach((el) => el.scrollTo(0, 0))
  }, [view])
  const closeForm = () => guidedForm ? guideMove(-1) : setForm(false)
  const closeConfirm = () => guidedConfirm ? guideMove(-1) : setConfirm(null)
  const addBooking = () => {
    if (guidedForm) return guideMove(1)
    const entry = Object.fromEntries(Object.entries(nv).map(([field, v]) => [field, v.trim()]))
    if (!entry.name || !entry.host || !entry.time || !entry.purpose)
      return toast('请填写访客姓名、受访人、事由和到访时间', 'info')
    if (entry.time < fmt(sec).slice(0, 5)) return toast('预约时间不能早于当前业务时间', 'info')
    const plate = normalizeQuery(entry.car)
    if (plate && !/^[\u4e00-\u9fff][A-Z][A-HJ-NP-Z0-9]{5,6}$/.test(plate)) return toast('请核对车牌号', 'info')
    entry.car = plate && plate.slice(0, 2) + '·' + plate.slice(2)
    if (
      s.visitors.some(
        (v) => v.name === entry.name && v.host === entry.host && v.time === entry.time && v.status !== '已拒绝',
      )
    )
      return toast('已存在同一时间的访客预约', 'info')
    actions.addVisitor({ ...entry, org: entry.org || '外部单位', status: '待审批', phone: '' })
    setForm(false)
    setVf('待审批')
    toast('预约已登记，等待审批', 'success')
  }
  const curH = Math.floor(sec / 3600)
  const rec3 = recommend(ac.occ)
  const flow = useMemo(() => {
    const hs = Array.from({ length: 24 }, (_, i) => i)
    return {
      grid: { left: 40, right: 10, top: 30, bottom: 22 },
      tooltip: C.tip,
      legend: { top: 0, right: 0, textStyle: { fontSize: 11 }, itemWidth: 10, itemHeight: 8 },
      xAxis: { type: 'category', data: hs.map((h) => h + '时'), ...C.axis },
      yAxis: { type: 'value', ...C.axis, name: '人次' },
      series: [
        {
          name: '入园',
          type: 'bar',
          barWidth: 7,
          data: ac.hin.map((v, i) => (i <= curH ? v : null)),
          itemStyle: { color: C.sg2, borderRadius: 2 },
          cursor: 'pointer',
        },
        {
          name: '离园',
          type: 'bar',
          barWidth: 7,
          data: ac.hout.map((v, i) => (i <= curH ? v : null)),
          itemStyle: { color: C.blue, borderRadius: 2 },
          cursor: 'pointer',
        },
        {
          name: 'AI 预测离园',
          type: 'line',
          data: FORECAST_OUT.map((v, i) => (i >= curH ? v : null)),
          smooth: true,
          symbol: 'none',
          lineStyle: { color: C.purple, type: 'dashed', width: 2 },
          areaStyle: { color: grad(C.purple, 0.12) },
        },
      ],
    }
  }, [ac.hin.join(), ac.hout.join(), curH])
  const onFlow = useCallback((p) => {
    if (p.componentType === 'series' && p.seriesType === 'bar')
      setHist({ hour: p.dataIndex + '时', kind: '有效人次', dir: p.seriesName })
  }, [])
  const search = () => {
    if (!normalizeQuery(q)) return toast('请输入姓名或车牌号', 'info')
    setQuery(q.trim())
  }
  const res = useMemo(() => {
    if (!query) return null
    const key = normalizeQuery(query)
    if (!key) return { who: '请核对姓名或车牌号', pts: [] }
    const records = ac.recs.filter((x) => normalizeQuery(x.obj).includes(key) || x.who.includes(query))
    if (!records.length) return { who: `当日未查询到“${query}”的通行记录`, pts: [] }
    const exact = records.filter((x) => normalizeQuery(x.plate) === key || x.obj.endsWith(' ' + query))
    // 仅沿本次预约编号关联人行和车行记录，避免把同名访客串在一起。
    const matches = s.visitors.filter(v => (normalizeQuery(v.car) === key || query === v.name) &&
      records.some(row => row.vis === v.id))
    const visit = view?.visitor || (matches.length === 1 ? matches[0] : null)
    const linked = visit?.id && (key === normalizeQuery(visit.car) || query === visit.name)
    const hits = (linked ? ac.recs.filter((x) => x.vis === visit.id) : exact.length ? exact : records).slice(-6)
    if (!hits.length) return { who: '本次预约暂无通行记录', pts: [] }
    const last = hits[hits.length - 1]
    const space = linked ? (facts[visit.id]?.vehicleInside ? facts[visit.id].space : null) : ac.where[last.plate]
    const mixed = new Set(hits.map((x) => x.obj)).size > 1
    const parked = space != null ? ' · 当前停放 ' + spaceName(space) : ''
    const who = linked
      ? `${visit.name}${visit.car ? ' · ' + visit.car : ''} · 受访人 ${visit.host}${parked}`
      : mixed
        ? `“${query}”相关记录 · 最近 ${hits.length} 条`
        : `${last.obj} · ${last.who}${parked}`
    const points = hits.map((x) => [
      fmt(x.t),
      x.gate,
      `${mixed ? x.obj + ' · ' : ''}${x.dir === '入' ? '入园' : '离园'} · ${x.res === '通过' ? x.way : x.res}${x.space != null ? ' · ' + spaceName(x.space) : ''}`,
      x.car ? 'Car' : 'ScanFace',
    ])
    if (last.plate === LANE_PLATE) {
      const related = s.events.find((e) => e.id === 'EV-1214-029')
      if (related)
        points.push([
          related.time,
          related.place,
          related.title + (related.archived ? ' · 已归档' : ' · 待核查'),
          'ParkingSquare',
        ])
    }
    return { who, pts: points.sort((a, b) => a[0].localeCompare(b[0])) }
  }, [query, ac, s.events, view, s.visitors, facts])
  const pick = (value) => {
    setQ(value)
    setQuery(value)
  }
  const peakNote =
    curH < 17
      ? `预计 17:00–19:00 离园约 ${FORECAST_OUT[17] + FORECAST_OUT[18]} 人次、车辆 ${FORECAST_COUT[17] + FORECAST_COUT[18]} 辆，建议提前开放东侧出口。`
      : curH < 19
        ? '当前为离园高峰时段，请关注各出口人员与车辆通行情况。'
        : `17:00–19:00 实际离园 ${ac.hout[17] + ac.hout[18]} 人次。`
  const latest = ac.recs.slice(-40).reverse()
  const recentVisitors = [...new Map(ac.recs.filter((x) => x.kind === 'v').map((x) => [x.vis, x])).values()]
    .sort((a, b) => b.t - a.t)
    .slice(0, 3)
  const zoneSpaces = ac.occ.slice(zone * 160, zone * 160 + 160)
  const zUsed = zoneSpaces.filter(Boolean).length
  const ORD = { 待审批: 0, 已审批: 1, 已到访: 2 }
  const visShown = s.visitors
    .filter((v) => vf === '全部' || v.status === vf)
    .sort((a, b) =>
      Number(b.id === view?.visitor.id) - Number(a.id === view?.visitor.id) ||
      (ORD[a.status] ?? 3) - (ORD[b.status] ?? 3) || a.time.localeCompare(b.time))
  const spInfo = sp != null ? ac.occ[sp] : null
  const sceneSpace = view && sp != null && sp === entry?.space
  const released = sceneSpace && !!sceneVisit?.carOut
  const confirmVisit = () => {
    if (guidedConfirm) return guideMove(1)
    const { visitor: v, status } = confirm
    if (!actions.visitor(v.id, status)) return toast('审批状态已更新，请重新查看预约', 'info')
    toast(`${v.name} · ${status}`, 'success')
    setConfirm(null)
  }
  const chargerUsed = ac.occ.slice(0, CHARGERS).filter(Boolean).length
  return (
    <div className="page" style={{
      gridTemplateRows: view ? 'auto clamp(344px, 36vh, 380px) minmax(260px, 1fr)' : 'auto 380px minmax(340px, 1fr)',
      height: '100%',
    }}>
      <div className="kpis">
        <Kpi
          icon="Users"
          grad="linear-gradient(135deg,#5cc6ff,#2f86e8)"
          label="在园人数"
          value={k.people.toLocaleString()}
          unit="人"
          sub={`员工 ${(k.people - k.visIn).toLocaleString()} · 访客 ${k.visIn}`}
        />
        <Kpi
          icon="ScanFace"
          grad="linear-gradient(135deg,#3fd3a0,#0a9f7c)"
          label="今日入园人次"
          value={k.pin.toLocaleString()}
          unit="次"
          sub={`离园 ${ac.pout.toLocaleString()} · 在园 ${k.people.toLocaleString()}`}
          onClick={() => setHist({ kind: '有效人次', dir: '入园' })}
        />
        <Kpi
          icon="UserCheck"
          grad="linear-gradient(135deg,#a48bff,#6b5ce7)"
          label="今日访客"
          value={k.visitors}
          unit="人"
          sub={`预约 ${s.visitors.length} · 待审批 ${s.visitors.filter((v) => v.status === '待审批').length}`}
          onClick={() => setVlist(true)}
        />
        <Kpi
          icon="Car"
          grad="linear-gradient(135deg,#6aa8ff,#3c6fe8)"
          label="在场车辆"
          value={k.cars}
          unit="辆"
          sub={`入场 ${k.cin} · 离场 ${k.cout}`}
          onClick={() => setHist({ kind: '车辆' })}
        />
        <Kpi
          icon="ParkingSquare"
          grad="linear-gradient(135deg,#3fd3c0,#0a8f80)"
          label="剩余车位"
          value={k.free}
          unit="个"
          sub={`已占 ${k.parked} · ${(k.parked / 4.8).toFixed(1)}%`}
        />
        <Kpi
          icon="BatteryCharging"
          grad="linear-gradient(135deg,#ffc96b,#f59e0b)"
          label="充电车位占用"
          value={chargerUsed}
          unit="个"
          sub={`共 ${CHARGERS} 个 · 空闲 ${CHARGERS - chargerUsed} 个`}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 440px', gap: 14, minHeight: 0 }}>
        <Card
          id="acc-trend"
          title="人员通行趋势"
          sub="点击柱子查看该时段记录"
          right={<AiBadge>离园高峰预测</AiBadge>}
          bodyStyle={{ overflow: 'hidden' }}
        >
          <div style={{ height: 'calc(100% - 42px)' }}>
            <Chart option={flow} onClick={onFlow} />
          </div>
          <div
            className="row"
            style={{ fontSize: 12.5, background: '#f3f0ff', borderRadius: 7, padding: '6px 10px', color: '#5a3fd0' }}
          >
            <Icon name="Sparkles" size={14} />
            {peakNote}
          </div>
        </Card>
        <Card
          id="acc-parking"
          title="智慧停车"
          sub="分区占用"
          right={
            <Seg
              items={[
                [0, 'A 区'],
                [1, 'B 区'],
                [2, 'C 区'],
              ]}
              value={zone}
              onChange={(z) => {
                setZone(z)
                setSp(null)
              }}
            />
          }
        >
          <div className="row muted" style={{ fontSize: 12, marginBottom: 6, gap: 12 }}>
            <span>{['A 区 · 充电车位 01–32', 'B 区 · 访客优先（近综合办公楼）', 'C 区 · 员工长期车位'][zone]}</span>
            <span style={{ marginLeft: 'auto' }}>
              占用{' '}
              <b className="num" style={{ color: 'var(--t1)' }}>
                {zUsed}
              </b>
              /160 · 空闲{' '}
              <b className="num" style={{ color: 'var(--sg-600)' }}>
                {160 - zUsed}
              </b>
            </span>
          </div>
          <div className="sp-grid">
            {zoneSpaces.map((o, j) => {
              const i = zone * 160 + j,
                rc = rec3.includes(i)
              return (
                <div
                  key={i}
                  onClick={() => setSp(i)}
                  title={spaceName(i) + (o ? ' · ' + o.plate : rc ? ' · 推荐车位' : ' · 空闲')}
                  className={sceneSpace && sp === i ? 'visit-spot' : i < CHARGERS ? 'ch' : ''}
                  style={{
                    outline: sp === i ? '2px solid #0a8f80' : 'none',
                    outlineOffset: 1,
                    background: o
                      ? o.vis
                        ? '#5b8dff'
                        : isEv(o.plate)
                          ? '#3fb37f'
                          : '#9fb3b0'
                      : rc
                        ? '#8b6cff'
                        : '#e3f4f1',
                  }}
                />
              )
            })}
          </div>
          <div className="row" style={{ gap: 12, fontSize: 12, marginTop: 8, flexWrap: 'wrap' }}>
            {[
              ['空闲', '#e3f4f1'],
              ['占用', '#9fb3b0'],
              ['新能源', '#3fb37f'],
              ['访客', '#5b8dff'],
              ['推荐车位', '#8b6cff'],
            ].map(([n, c]) => (
              <span key={n} className="row" style={{ gap: 4 }}>
                <i style={{ width: 12, height: 12, borderRadius: 3, background: c }} />
                {n}
              </span>
            ))}
          </div>
          {sp != null ? (
            <div
              className={sceneSpace ? 'visit-space-info' : undefined}
              style={{
                fontSize: 12.5,
                marginTop: 8,
                background: '#f6f9f8',
                borderRadius: 7,
                padding: '7px 10px',
                lineHeight: 1.7,
              }}
            >
              <b>{spaceName(sp)} 号车位</b>
              {sceneSpace && (
                <span className="tag green">{released ? '已释放' : '已分配'}</span>
              )}
              {released && <span> · {view.visitor.car} 已离场</span>}
              {sp < CHARGERS ? ' · 充电桩' : ''} ·{' '}
              {released && spInfo && <span>当前车位已重新分配 · </span>}
              {spInfo ? (
                <>
                  {spInfo.plate} · {spInfo.who} ·{' '}
                  {spInfo.since < 0
                    ? '昨日夜间停放'
                    : `${fmt(spInfo.since).slice(0, 5)} 入场，已停${sec - spInfo.since < 60 ? '不足 1 分钟' : ' ' + Math.floor((sec - spInfo.since) / 60) + ' 分钟'}`}
                  {isEv(spInfo.plate) && sp < CHARGERS ? ' · 充电车位' : ''}
                </>
              ) : rec3.includes(sp) ? (
                '访客优先车位，靠近综合办公楼'
              ) : (
                '空闲'
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12.5, marginTop: 8, lineHeight: 1.7 }} className="muted">
              {k.unparked ? `在场 ${k.cars} 辆，已入位 ${k.parked} 辆，${k.unparked} 辆未入位。` : ''}访客优先分配 B
              区车位。
            </div>
          )}
        </Card>
        <Card
          id="acc-visitors"
          title="访客管理"
          right={
            <>
              <button className="btn sm" onClick={() => setVlist(true)}>
                台账
              </button>
              <button
                className="btn sm pri"
                onClick={() => {
                  setNv({
                    name: '',
                    org: '',
                    host: '',
                    purpose: '',
                    time: fmt(Math.min(86399, Math.ceil((sec + 900) / 900) * 900)).slice(0, 5),
                    car: '',
                  })
                  setForm(true)
                }}
              >
                <Icon name="Plus" size={13} />
                新增预约
              </button>
            </>
          }
        >
          <div className="row" style={{ gap: 5, marginBottom: 4, flexWrap: 'wrap' }}>
            {['全部', '待审批', '已审批', '已到访', '已离园', '已拒绝', '未到访']
              .filter((x) => !['已拒绝', '未到访'].includes(x) || vf === x || s.visitors.some((v) => v.status === x))
              .map((x) => (
                <button
                  key={x}
                  className={'tag ' + (vf === x ? 'green' : 'gray')}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setVf(x)}
                >
                  {x} {x === '全部' ? s.visitors.length : s.visitors.filter((v) => v.status === x).length}
                </button>
              ))}
          </div>
          {visShown.map((v) => (
            <div key={v.id} className={v.id === view?.visitor.id ? 'row visit-current' : 'row'} style={{ padding: '7px 0', borderBottom: '1px dashed var(--line)' }}>
              <div
                className="avatar"
                style={{ width: 30, height: 30, background: 'var(--sg-100)', fontSize: 13, flex: 'none' }}
              >
                {v.name[0]}
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <b>{v.name}</b>{' '}
                <span className="muted" style={{ fontSize: 12 }}>
                  {v.org}
                </span>
                <div className="muted" style={{ fontSize: 12 }}>
                  {v.time} · 受访人 {v.host} · {v.purpose}
                  {v.car && <span style={{ whiteSpace: 'nowrap' }}> · {v.car}</span>}
                  {facts[v.id].vehicleInside && v.status !== '已到访' && <span className="visit-flag">车辆在场</span>}
                  {facts[v.id].carOut && v.status === '已到访' && <span className="visit-flag">车辆已出场</span>}
                </div>
              </div>
              {v.status === '待审批' ? (
                <>
                  <button
                    className="btn sm"
                    onClick={() => setConfirm({ visitor: v, status: '已拒绝', label: '拒绝预约' })}
                  >
                    拒绝
                  </button>
                  <button
                    className="btn sm pri"
                    onClick={() => setConfirm({ visitor: v, status: '已审批', label: '通过审批' })}
                  >
                    审批
                  </button>
                </>
              ) : ['已审批', '已到访', '已离园'].includes(v.status) ? (
                <div className="visit-status">
                  <span className={'tag ' + (v.status === '已到访' ? 'green' : v.status === '已审批' ? 'blue' : 'gray')}>
                    {v.status === '已到访' ? '在园' : v.status}
                  </span>
                  <button className="btn sm" onClick={() => setDetailsId(v.id)}>通行详情</button>
                </div>
              ) : (
                <span className={'tag ' + (v.status === '已拒绝' ? 'red' : 'gray')}>{v.status}</span>
              )}
            </div>
          ))}
          {!visShown.length && <Empty text="暂无访客" />}
        </Card>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 14, minHeight: 0 }}>
        <Card id="acc-search" title="人车融合检索" sub="姓名 / 车牌">
          <div className="row" style={{ gap: 8 }}>
            <div
              className="row grow"
              style={{ border: '1.5px solid var(--sg-300)', borderRadius: 9, padding: '2px 10px' }}
            >
              <Icon name="Search" size={16} color="#0a8f80" />
              <input
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setQuery('')
                }}
                onKeyDown={(e) => e.key === 'Enter' && search()}
                style={{ border: 0, outline: 0, flex: 1, padding: '7px 0', fontSize: 13.5 }}
                placeholder="输入车牌或姓名"
              />
            </div>
            <button className="btn pri" id="acc-search-btn" onClick={search}>
              检索
            </button>
            {[
              ...new Set(
                [
                  s.visitors.find((v) => v.status === '已到访')?.name,
                  ac.recs.find((x) => x.noSpace)?.plate || latest.find((x) => x.car && x.dir === '入')?.plate,
                ].filter(Boolean),
              ),
            ].map((x) => (
              <button key={x} className="chip" style={{ cursor: 'pointer' }} onClick={() => pick(x)}>
                {x}
              </button>
            ))}
          </div>
          {res ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>{res.who}</div>
              <div className="row" style={{ alignItems: 'flex-start', gap: 0 }}>
                {res.pts.map((p, i) => (
                  <div key={i} style={{ flex: 1, position: 'relative', textAlign: 'center' }}>
                    {i > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 18,
                          left: 'calc(-50% + 19px)',
                          right: 'calc(50% + 19px)',
                          height: 2,
                          background: 'var(--sg-300)',
                        }}
                      />
                    )}
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: '50%',
                        margin: '0 auto',
                        background: i === res.pts.length - 1 ? 'var(--sg-600)' : '#fff',
                        color: i === res.pts.length - 1 ? '#fff' : 'var(--sg-600)',
                        border: '2px solid var(--sg-500)',
                        display: 'grid',
                        placeItems: 'center',
                        position: 'relative',
                      }}
                    >
                      <Icon name={p[3]} size={17} />
                    </div>
                    <div className="num" style={{ fontSize: 12, color: 'var(--sg-600)', marginTop: 6 }}>
                      {p[0]}
                    </div>
                    <b style={{ fontSize: 13 }}>{p[1]}</b>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {p[2]}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 14 }}>
              <div className="muted" style={{ fontSize: 12.5, marginBottom: 6 }}>
                近期访客通行
              </div>
              {recentVisitors.map((x) => (
                <button type="button" key={x.k} className="recent-passage" onClick={() => pick(x.obj.slice(3))}>
                  <span className="num">{fmt(x.t)}</span>
                  <b>{x.obj.slice(3)}</b>
                  <span>{x.gate}</span>
                  <span className={'tag ' + (x.dir === '入' ? 'green' : 'gray')}>
                    {x.dir === '入' ? '入园' : '离园'}
                  </span>
                  <Icon name="ChevronRight" size={14} />
                </button>
              ))}
            </div>
          )}
        </Card>
        <Card
          id="acc-records"
          title="出入口通行记录"
          sub="通行详情及关联点位"
          right={
            <>
              <span className="row" style={{ gap: 5, fontSize: 12, color: 'var(--sg-600)' }}>
                <i style={{ width: 7, height: 7, borderRadius: 4, background: '#22c55e' }} />
                {fmt(sec)}
              </span>
              <button className="btn sm" onClick={() => setHist({})}>
                <Icon name="History" size={13} />
                历史记录
              </button>
            </>
          }
          bodyStyle={{ paddingTop: 0 }}
        >
          <table className="tbl">
            <thead>
              <tr>
                <th>时间</th>
                <th>出入口</th>
                <th>对象</th>
                <th>方式</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              {latest.map((row, i) => (
                <tr
                  key={row.k}
                  className={'hov' + (i === 0 ? ' newrow' : '')}
                  style={view?.visitor.id && row.vis === view.visitor.id ? { background: 'var(--sg-50)' } : undefined}
                  onClick={() => setRec(row)}
                >
                  <td className="num">{fmt(row.t)}</td>
                  <td>
                    {row.gate}
                    <span className="muted" style={{ fontSize: 11 }}>
                      {' '}
                      · {row.dir}
                    </span>
                  </td>
                  <td>{row.obj}</td>
                  <td>{row.way}</td>
                  <td>
                    <span className={'tag ' + row.cls}>{row.res}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      {rec && <RecordModal rec={rec} onClose={() => setRec(null)} />}
      {hist && <HistoryModal ac={ac} init={hist} onClose={() => setHist(null)} />}
      {vlist && <VisitorModal visitors={s.visitors} facts={facts} onClose={() => setVlist(false)} />}
      {selected && (
        <VisitPassage
          key={selected.id + (resultMode || '')}
          visitor={selected}
          facts={facts[selected.id]}
          mode={resultMode}
          readOnly={s.inDemo}
          onClose={() => {
            if (resultMode) dismissView(view)
            setDetailsId(null)
          }}
          onUpdate={row => {
            if (row.space != null) {
              setZone(Math.floor(row.space / 160))
              setSp(row.space)
            }
            setVf('全部')
          }}
        />
      )}
      {confirm && (
        <Modal
          title={confirm.label}
          icon="UserCheck"
          width={460}
          onClose={closeConfirm}
          foot={
            <>
              <button className="btn" onClick={closeConfirm}>
                取消
              </button>
              <button className="btn pri" onClick={confirmVisit}>
                确认{confirm.label}
              </button>
            </>
          }
        >
          <div className="kv">
            <span>访客</span>
            <b>
              {confirm.visitor.name} · {confirm.visitor.org}
            </b>
            <span>预约时间</span>
            <span>
              {SIM_DATE} {confirm.visitor.time}
            </span>
            <span>受访人</span>
            <span>
              {confirm.visitor.host} · {confirm.visitor.purpose}
            </span>
            {confirm.visitor.car && (
              <>
                <span>关联车辆</span>
                <span>{confirm.visitor.car}</span>
              </>
            )}
            <span>办理时间</span>
            <span>
              {SIM_DATE} {fmt(sec)}
            </span>
          </div>
          <p className="muted">
            {confirm.status === '已审批'
              ? '审批通过后，本次访问的临时权限生效。到访以入口识别结果为准。'
              : '确认后将拒绝本次预约，不发放临时通行权限。'}
          </p>
        </Modal>
      )}
      {form && (
        <Modal
          title="新增访客预约"
          icon="UserPlus"
          width={480}
          onClose={closeForm}
          foot={
            <>
              <button className="btn" onClick={closeForm}>
                取消
              </button>
              <button className="btn pri" onClick={addBooking}>
                提交
              </button>
            </>
          }
        >
          <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr', gap: 10, alignItems: 'center' }}>
            {[
              ['name', '姓名 *'],
              ['org', '单位'],
              ['host', '受访人 *'],
              ['purpose', '事由 *'],
              ['time', '到访时间 *'],
              ['car', '车牌（选填）'],
            ].map(([kk, l]) => [
              <span key={kk + 'l'} className="muted">
                {l}
              </span>,
              <input
                key={kk}
                type={kk === 'time' ? 'time' : 'text'}
                aria-label={l}
                maxLength={48}
                readOnly={guidedForm}
                value={nv[kk]}
                onChange={(e) => setNv({ ...nv, [kk]: e.target.value })}
                style={{ border: '1px solid var(--line)', borderRadius: 7, padding: '7px 10px' }}
              />,
            ])}
          </div>
        </Modal>
      )}
    </div>
  )
}
