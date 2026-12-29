import { useMemo, useState } from 'react'
import { Card, Kpi, Seg, AlertRow } from '../components/common'
import IsoCampus from '../components/IsoCampus'
import Chart, { C } from '../components/Chart'
import { loadOption, sectionColors } from '../components/LoadTrend'
import { SECTIONS, PERCENTAGES, PLAN_SAVINGS, LIMIT, trend, trendText } from '../data/energy'
import Icon from '../components/Icon'
import { useStore, useTick, kpis, activeEvents, SIM_DATE, go, ui, actions, fmtTime } from '../store'

const KG = {
  e: 'linear-gradient(135deg,#3fd3a0,#0a9f7c)',
  l: 'linear-gradient(135deg,#6aa8ff,#3c6fe8)',
  c: 'linear-gradient(135deg,#8ee08a,#2fb36a)',
  p: 'linear-gradient(135deg,#5cc6ff,#2f86e8)',
  v: 'linear-gradient(135deg,#a48bff,#6b5ce7)',
  d: 'linear-gradient(135deg,#3fd3c0,#0a8f80)',
}
const fmt = (v, d = 1) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })

function Change({ value }) {
  return (
    <>
      较昨日同期 <span className={value > 0 ? 'up' : 'down'}>{trendText(value)}</span>
    </>
  )
}

export default function Home() {
  const s = useStore()
  const sec = useTick()
  const k = kpis(s, sec)
  const act = activeEvents(s).sort((a, b) => b.time.localeCompare(a.time))
  const [layer, setLayer] = useState('all')
  const [range, setRange] = useState('today')
  const minuteKey = k.minute
  const opt = useMemo(() => loadOption(k, s.energy.strategy, range), [minuteKey, s.energy.strategy, range])
  const donut = useMemo(
    () => ({
      tooltip: { ...C.tip, trigger: 'item', formatter: '{b} {d}%' },
      series: [
        {
          type: 'pie',
          radius: ['62%', '84%'],
          center: ['50%', '50%'],
          padAngle: 2,
          itemStyle: { borderRadius: 4 },
          label: { show: false },
          data: SECTIONS.map((name, i) => ({
            name,
            value: PERCENTAGES[i],
            itemStyle: { color: sectionColors[i] },
          })),
        },
      ],
    }),
    [],
  )
  const pending = act.filter((e) => e.step < 4)
  const top = pending.find((e) => e.level === '紧急') || pending.find((e) => e.level === '重要') || pending[0]
  return (
    <div
      className="page"
      style={{ gridTemplateRows: 'auto minmax(var(--park-min),1fr) var(--plot-height)', height: '100%' }}
    >
      <div className="kpis">
        <Kpi
          illustrated
          icon="Zap"
          grad={KG.e}
          label="今日用电量"
          value={fmt(k.kwh)}
          unit="kWh"
          sub={<Change value={k.deltaKwh} />}
          onClick={() => go('#/energy')}
        />
        <Kpi
          illustrated
          icon="Activity"
          grad={KG.l}
          label="实时负荷"
          value={fmt(k.load)}
          unit="kW"
          sub={<Change value={k.deltaLoad} />}
          onClick={() => go('#/energy')}
        />
        <Kpi
          illustrated
          icon="Leaf"
          grad={KG.c}
          label="今日碳排放"
          value={fmt(k.carbon, 2)}
          unit="tCO₂"
          sub={<Change value={k.deltaKwh} />}
          onClick={() => go('#/energy')}
        />
        <Kpi
          illustrated
          icon="Users"
          grad={KG.p}
          label="在园人数"
          value={k.people.toLocaleString()}
          unit="人"
          sub={
            <>
              今日访客 <b className="num">{k.visitors}</b> 人
            </>
          }
          onClick={() => go('#/access')}
        />
        <Kpi
          illustrated
          icon="Car"
          grad={KG.v}
          label="在场车辆"
          value={k.cars}
          unit="辆"
          sub={
            <>
              {k.unparked > 0 ? `未入位 ${k.unparked} · 余位 ` : '剩余车位 '}
              <b className="num">{k.free}</b> 个
            </>
          }
          onClick={() => go('#/access')}
        />
        <Kpi
          illustrated
          icon="Server"
          grad={KG.d}
          label="设备在线率"
          value={k.online}
          unit="%"
          sub={
            <>
              在线设备 <b className="num">{(k.devices - k.offline).toLocaleString()}</b> 台
            </>
          }
          onClick={() => go('#/ops')}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 430px', gap: 14, minHeight: 0 }}>
        <div className="card" style={{ padding: 0, overflow: 'hidden' }} id="home-map">
          <IsoCampus layer={layer} setLayer={setLayer} onSelect={(id) => go('#/twin/' + id)} />
        </div>
        <Card
          title={
            <>
              实时告警{' '}
              <span className={`tag ${top ? 'l-' + top.level : 'green'} num`} style={{ marginLeft: 2 }}>
                {act.length}
              </span>
            </>
          }
          right={
            <button className="link" onClick={() => go('#/events')}>
              查看全部 <Icon name="ChevronRight" size={14} />
            </button>
          }
          id="home-alerts"
          bodyStyle={{ overflow: 'auto', paddingTop: 2 }}
        >
          {act.map((e) => (
            <AlertRow key={e.id} e={e} onClick={() => go('#/events/' + e.id)} />
          ))}
          {!act.length && (
            <div className="empty">
              <Icon name="ShieldCheck" size={36} color="#22a596" />
              <div style={{ marginTop: 8 }}>当前无待处理告警，园区运行平稳</div>
            </div>
          )}
        </Card>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr 430px', gap: 14, minHeight: 0 }}>
        <Card
          title="用电负荷趋势"
          right={
            <Seg
              items={[
                ['today', '今日'],
                ['7d', '近7日'],
                ['30d', '近30日'],
              ]}
              value={range}
              onChange={setRange}
            />
          }
          id="home-load"
        >
          <Chart option={opt} />
        </Card>
        <Card
          title="分项能耗"
          right={
            <button className="link" onClick={() => go('#/energy')}>
              详情 <Icon name="ChevronRight" size={14} />
            </button>
          }
        >
          <div style={{ display: 'flex', height: '100%', alignItems: 'center' }}>
            <div style={{ width: '52%', height: '100%', position: 'relative' }}>
              <Chart option={donut} />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'grid',
                  placeItems: 'center',
                  pointerEvents: 'none',
                  textAlign: 'center',
                }}
              >
                <div>
                  <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>
                    {fmt(k.kwh)}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    总用电量 kWh
                  </div>
                </div>
              </div>
            </div>
            <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingLeft: 10 }}>
              {SECTIONS.map((n, i) => (
                <div key={n} className="row">
                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: sectionColors[i] }} />
                  <span className="grow" style={{ color: '#4d5f5d' }}>
                    {n}
                  </span>
                  <b className="num" style={{ fontSize: 16 }}>
                    {PERCENTAGES[i]}%
                  </b>
                </div>
              ))}
            </div>
          </div>
        </Card>
        <div className="card ai-card" id="home-brief" style={{ padding: '14px 18px' }}>
          <div className="row">
            <span className="ai-title">
              <Icon name="Sparkles" size={19} />
              AI 运行简报
            </span>
            <span className="muted num" style={{ marginLeft: 'auto', fontSize: 12 }}>
              {SIM_DATE.replaceAll('-', '.')} {fmtTime(sec, false)}
            </span>
          </div>
          <div style={{ marginTop: 6 }}>
            <div className="ai-line">
              <Icon name="Activity" size={16} />
              <span>
                {s.energy.strategy ? '优化后' : '预计'} <b>{k.peakTime}</b> 峰值 <b>{k.peak.toFixed(1)} kW</b>
                {k.peak > LIMIT ? '，超限 ' + trend(k.peak, LIMIT).toFixed(1) + '%' : '，未超限'}
              </span>
            </div>
            <div className="ai-line">
              <Icon name="Leaf" size={16} />
              <span>
                空调用电占 <b>{PERCENTAGES[0]}%</b>，方案预计节电 <b>{PLAN_SAVINGS} kWh</b>
              </span>
            </div>
            <div className="ai-line">
              <Icon name="Bell" size={16} />
              {act.length ? (
                <span>
                  {top ? <>待处理 <b>{act.length}</b> 条，优先关注<b>{top.title}</b></>
                    : <>现场处置已完成，待复核 <b>{act.filter(e => e.step === 4).length}</b> 条，待归档 <b>{act.filter(e => e.step === 5).length}</b> 条</>}
                </span>
              ) : (
                <span>
                  今日事件已全部闭环，平均用时 <b>{k.avgClose}</b> 分钟
                </span>
              )}
            </div>
          </div>
          <div className="row" style={{ marginTop: 'auto', gap: 10 }}>
            {!s.energy.strategy && (
              <button className="btn ghost grow" onClick={() => actions.applyStrategy()}>
                <Icon name="Wand2" size={15} />
                采纳优化方案
              </button>
            )}
            <button className="btn pri grow" onClick={() => ui.emit('openAI')}>
              <Icon name="Sparkles" size={15} />问 AI 助手
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
