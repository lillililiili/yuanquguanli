import { useMemo, useState, useEffect } from 'react'
import { useStore, kpis, go, activeEvents } from '../store'
import { AlertRow, Seg, usePaged, Pager, SearchBox, Sel, Loading, Empty, Card, downloadCSV } from '../components/common'
import { AlertStatus, alertStage, ALERT_STAGES } from '../components/AlertStatus'
import EventDetail from '../components/EventDetail'
import Icon, { CAT_ICON } from '../components/Icon'
import { hexA } from '../components/Chart'
import { histEvents, dayOf } from '../data/history'
import { STAFF } from '../data/park'
import { toast } from '../store'

const CATS = ['全部', '安防', '消防', '能源', '设备', '环境', '通行']

function HistRow({ e, on, onClick }) {
  const c = '#738a98'
  return (
    <div className="al" onClick={onClick} style={{ background: on ? 'var(--sg-100)' : undefined, borderRadius: 8 }}>
      <div className="ico" style={{ background: hexA(c, 0.1), color: c }}>
        <Icon name={CAT_ICON[e.cat] || 'Bell'} size={18} />
      </div>
      <div className="grow">
        <div className="t">
          {e.title}
        </div>
        <div className="p">{e.place}</div>
      </div>
      <div className="tm">
        <span className="num">
          {e.date.slice(5)} {e.time}
        </span>
        <AlertStatus e={e} />
      </div>
    </div>
  )
}

function HistDetail({ e }) {
  const u = STAFF.find((x) => x.id === e.assignee)
  // 历史档案只包含发现与闭环时刻，未记录的节点保留处理内容。
  const tl = [
    ['发现', e.time, `${e.source}${e.ai ? '（AI 主动发现）' : ''}`],
    ['处置', '', `${u?.name} · ${e.result}`],
    ['复核', '', e.review],
    ['归档', e.closed, `闭环用时 ${e.minutes} 分钟`],
  ]
  function exportRecord() {
    downloadCSV(`${e.id}_处置记录.csv`, [
      ['事件编号', '事件名称', '初始告警等级', '位置', '环节', '时间', '内容'],
      ...tl.map(([step, time, content]) => [
        e.id,
        e.title,
        e.level,
        e.place,
        step,
        time ? e.date + ' ' + time : '',
        content,
      ]),
    ])
    toast('处置记录已导出', 'success')
  }
  return (
    <Card
      title={
        <>
          {e.title}
          <AlertStatus e={e} />
        </>
      }
      sub={e.id}
      right={
        <button className="btn sm" onClick={exportRecord}>
          <Icon name="Download" size={13} />
          导出处置记录
        </button>
      }
    >
      <div
        className="kv"
        style={{ gridTemplateColumns: 'auto 1fr auto 1fr', gap: '10px 18px', fontSize: 13.5, marginBottom: 16 }}
      >
        <span>类别</span>
        <span>{e.cat}</span>
        <span>位置</span>
        <span>{e.place}</span>
        <span>发现时间</span>
        <span className="num">
          {e.date} {e.time}
        </span>
        <span>闭环时间</span>
        <span className="num">
          {e.date} {e.closed}
        </span>
        <span>发现方式</span>
        <span>{e.source}</span>
        <span>闭环用时</span>
        <span className="num">{e.minutes} 分钟</span>
        <span>处置人</span>
        <span>
          {u?.name} · {u?.role}
        </span>
        <span>处置结果</span>
        <span>{e.result}</span>
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>
        处置留痕
      </div>
      {tl.map(([s, t, x], i) => (
        <div key={s} className="row" style={{ alignItems: 'flex-start', gap: 12, padding: '6px 0' }}>
          <div
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              background: 'var(--sg-600)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              fontSize: 11,
              flex: 'none',
            }}
          >
            {i + 1}
          </div>
          <b style={{ width: 40 }}>{s}</b>
          <span className="num muted" style={{ width: 64 }}>
            {t}
          </span>
          <span className="grow">{x}</span>
        </div>
      ))}
    </Card>
  )
}

export default function Events({ params }) {
  const s = useStore()
  const k = kpis(s)
  const requested = s.events.find((event) => event.id === params[0])
  const requestedHistory = histEvents().find((event) => event.id === params[0])
  const [tab, setTab] = useState(() => (requestedHistory ? 'hist' : requested?.archived ? 'done' : 'open'))
  const [cat, setCat] = useState('全部')
  const [q, setQ] = useState('')
  const [day, setDay] = useState('近 30 日')
  const [lv, setLv] = useState('全部等级')
  const today = s.events
    .filter((e) => (tab === 'open' ? !e.archived : tab === 'done' ? e.archived : true))
    .filter((e) => cat === '全部' || e.cat === cat)
    .filter((e) => !q || (e.title + e.place + e.id).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.time.localeCompare(a.time))
  const H = histEvents()
  const hist = useMemo(
    () =>
      H.filter(
        (e) =>
          (cat === '全部' || e.cat === cat) &&
          (day === '近 30 日' || e.date === day) &&
          (lv === '全部等级' || e.level === lv) &&
          (!q || (e.title + e.place + e.id).toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [cat, day, lv, q],
  )
  const pg = usePaged(tab === 'hist' ? hist : today, 8)
  const selected = pg.rows.find((e) => e.id === params[0]) || pg.rows[0]
  const hsel = tab === 'hist' ? selected : null
  const sel = tab !== 'hist' ? selected : null
  // 路由直接定位到事件所在页，切换筛选时只展示当前结果内的明细。
  useEffect(() => {
    const target = requestedHistory || requested
    if (!target || pg.rows.some((item) => item.id === target.id)) return
    const next = requestedHistory ? 'hist' : requested.archived ? 'done' : 'open'
    const rows = requestedHistory
      ? H
      : s.events.filter((item) => !!item.archived === !!requested.archived).sort((a, b) => b.time.localeCompare(a.time))
    setTab(next)
    setCat('全部')
    setQ('')
    setDay('近 30 日')
    setLv('全部等级')
    pg.setPage(Math.floor(rows.findIndex((item) => item.id === target.id) / pg.size) + 1)
  }, [params[0], requested?.archived])
  function select(e) {
    go('#/events/' + e.id)
  }
  const queue = activeEvents(s)
  const stages = ALERT_STAGES.map(label => ({
    label, count: queue.filter(e => alertStage(e) === label).length,
  })).filter(x => x.count)
  const aiRate = Math.round((k.aiFound / k.total) * 100)
  const sw = (t) => {
    setTab(t)
    pg.reset()
    if (params[0]) go('#/events')
  }
  return (
    <div className="page ev-board" style={{ gridTemplateColumns: 'clamp(340px, 24vw, 470px) minmax(0, 1fr)', alignItems: 'start' }}>
      <div className="ev-queue"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          position: 'sticky',
          top: 0,
          maxHeight: 'calc(100vh - clamp(60px, 4.74vw, 78px) - 30px)',
        }}
      >
        <div className="card ev-summary" style={{ padding: '14px 16px' }}>
          <div className="row" style={{ marginBottom: 10 }}>
            <b style={{ fontSize: 16 }}>今日事件态势</b>
            <span className="tag purple" style={{ marginLeft: 'auto' }}>
              智能识别占比 {aiRate}%
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8, textAlign: 'center' }}>
            {[
              ['今日事件', k.total, ''],
              ['待处理', k.active, 'var(--red)'],
              ['已闭环', k.closed, 'var(--sg-600)'],
              ['平均闭环', k.avgClose + '′', 'var(--blue)'],
            ].map(([l, v, c]) => (
              <div key={l} style={{ background: '#f6f9f8', borderRadius: 8, padding: '8px 0' }}>
                <div className="num" style={{ fontSize: 22, fontWeight: 700, color: c }}>
                  {v}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {l}
                </div>
              </div>
            ))}
          </div>
          {stages.length > 0 && <div className="ev-stages" aria-label="待处理事件分布">
            {stages.map(x => <span key={x.label} data-stage={x.label}><i/>{x.label} <b className="num">{x.count}</b></span>)}
          </div>}
        </div>
        <div className="card ev-list">
          <div style={{ padding: '12px 14px 6px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Seg
              items={[
                ['open', `待处理 ${activeEvents(s).length}`],
                ['done', `今日已归档 ${s.events.filter((e) => e.archived).length}`],
                ['all', '今日全部'],
                ['hist', '历史事件'],
              ]}
              value={tab}
              onChange={sw}
            />
            <div className="row" style={{ flexWrap: 'wrap', gap: 5 }}>
              {CATS.map((c) => (
                <button
                  key={c}
                  className={'tag ' + (cat === c ? 'green' : 'gray')}
                  style={{ cursor: 'pointer' }}
                  onClick={() => {
                    setCat(c)
                    pg.reset()
                  }}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 6 }}>
              <SearchBox
                value={q}
                onChange={(v) => {
                  setQ(v)
                  pg.reset()
                }}
                placeholder="标题 / 位置 / 编号"
                width={tab === 'hist' ? 150 : '100%'}
              />
              {tab === 'hist' && (
                <>
                  <Sel
                    value={day}
                    onChange={(v) => {
                      setDay(v)
                      pg.reset()
                    }}
                    items={['近 30 日', ...Array.from({ length: 30 }, (_, i) => dayOf(i + 1))]}
                  />
                  <Sel
                    value={lv}
                    onChange={(v) => {
                      setLv(v)
                      pg.reset()
                    }}
                    items={['全部等级', '紧急', '重要', '一般']}
                  />
                </>
              )}
            </div>
          </div>
          <div className="scroll" style={{ padding: '0 12px' }}>
            <Loading on={pg.loading}>
              {tab === 'hist'
                ? pg.rows.map((e) => <HistRow key={e.id} e={e} on={hsel?.id === e.id} onClick={() => select(e)} />)
                : pg.rows.map((e) => (
                    <div
                      key={e.id}
                      className={sel?.id === e.id ? 'ev-selected' : ''}
                      style={{ borderRadius: 8 }}
                    >
                      <AlertRow e={e} onClick={() => select(e)}>
                        {e.step >= 4 && !e.archived ? (
                          <div className="ev-snapshot ev-processed">
                            <Icon name="CircleCheck" size={14} />
                            {e.step === 4 ? '已提交现场反馈' : '复核已通过'}
                          </div>
                        ) : e.metric && !e.archived && (
                          <div className="ev-snapshot"><span>{e.metric.label}</span><b>{e.metric.value}</b></div>
                        )}
                      </AlertRow>
                    </div>
                  ))}
              {!pg.total && <Empty text="暂无事件" />}
            </Loading>
          </div>
          <div style={{ padding: '0 12px 10px' }}>
            <Pager pg={pg} compact />
          </div>
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        {hsel ? (
          <HistDetail e={hsel} />
        ) : sel ? (
          <EventDetail key={sel.id} e={sel} />
        ) : (
          <Card title="事件详情">
            <Empty text="当前筛选条件下无事件" />
          </Card>
        )}
      </div>
    </div>
  )
}
