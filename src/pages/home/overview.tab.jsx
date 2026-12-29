// P02 综合态势
import { useMemo, useState } from 'react'
import { accessSummary } from '../../api/access'
import { energyByCategory, energyLoadCurve, energyLoadDaily, energySummary } from '../../api/energy'
import { overviewHome } from '../../api/overview'
import { powerSummary } from '../../api/power'
import { go } from '../../bus'
import { Card, Empty, ErrorBox, Loading, Seg, StatusTag } from '../../components/base'
import CampusMap from '../../components/CampusMap'
import Chart from '../../components/Chart'
import Icon from '../../components/Icon'
import { useLive } from '../../components/live'
import ParkMetric from '../../components/ParkMetric'
import { day, num } from '../../format'
import { can, useSession } from '../../session'
import { CATEGORY_COLOR } from '../energy/charts'
import { CategoryIcon } from '../events/parts'
import { dayOption, peakOption, sameTimeYesterday, shareOption, shortTime } from './charts'
import './home.css'

export const meta = { page: 'home', tab: 'overview', name: '综合态势', order: 10, need: 'home:view' }

const openBuilding = (b) => go('#/twin/' + b.id)

export default function Home() {
  const { permissions } = useSession()
  const see = (page) => can(permissions, page + ':view')
  const energy = useLive(() => energySummary())
  const power = useLive(powerSummary, { ms: 30_000 })
  const access = useLive(() => accessSummary(), { topics: 'parking' })
  const home = useLive(overviewHome, { topics: 'event' })
  const curve = useLive(() => {
    const date = day()
    return Promise.all([energyLoadCurve(date), energyLoadCurve(day(-1))]).then(([today, yesterday]) => ({ date, today, yesterday }))
  })
  const e = energy.data
  const a = access.data
  const device = home.data?.device
  const before = power.data?.loadKw != null && curve.data ? sameTimeYesterday(curve.data.yesterday.items, power.data.dataAt) : null
  return (
    <div className="page hm-page">
      <div className="kpis">
        <Kpi icon="Zap" label="今日用电量" value={num(e?.energyKwh, 1)} unit="kWh" from={energy} href={see('energy') && '#/energy'}>
          <Change pct={e?.changePct} />
        </Kpi>
        <Kpi icon="Activity" label="实时负荷" value={num(power.data?.loadKw, 1)} unit="kW" from={power} href={see('power') && '#/power'}>
          <Change pct={before ? ((power.data.loadKw - before) / before) * 100 : null} />
        </Kpi>
        <Kpi icon="Leaf" label="今日碳排放" value={num(e?.carbonKg == null ? null : e.carbonKg / 1000, 2)} unit="tCO₂" from={energy} href={see('energy') && '#/energy'}>
          每度电 <b className="num">{num(e?.carbonFactor, 3)}</b> kg
        </Kpi>
        <Kpi icon="Users" label="在园人数" value={num(a?.peopleInPark)} unit="人" from={access} href={see('access') && '#/access'}>
          今日访客 <b className="num">{num(a?.visitorTodayCount)}</b> 人
        </Kpi>
        <Kpi icon="Car" label="在场车辆" value={num(a?.carsInPark)} unit="辆" from={access} href={see('access') && '#/access'}>
          {a?.carsWithoutSpace > 0 && `未入位 ${num(a.carsWithoutSpace)} · `}余位 <b className="num">{num(a?.spaceFree)}</b>
        </Kpi>
        <Kpi icon="Server" label="设备在线率" value={num(device?.onlineRatePct, 1)} unit="%" from={home} href={see('ops') && '#/ops/devices'}>
          在线 <b className="num">{num(device?.onlineCount)}</b> / {num(device?.total)} 台
        </Kpi>
      </div>
      <div className="hm-main">
        <div className="card" id="home-map"><CampusMap onSelect={see('twin') ? openBuilding : undefined} /></div>
        <div className="hm-charts">
          <LoadTrend curve={curve} />
          <Share more={see('energy')} />
        </div>
        <Alerts from={home} link={see('event')} />
      </div>
    </div>
  )
}

function Kpi({ icon, label, value, unit, from, href, children }) {
  const Tag = href && !from.error ? 'a' : 'div'
  return (
    <Tag className="card kpi" href={href && !from.error ? href : undefined}>
      <ParkMetric name={icon} />
      <div className="grow">
        <div className="lb">{label}</div>
        <div className="v num">{value}<small>{unit}</small></div>
        <div className="s">{from.error ? <button className="link-btn" title={from.error.message} onClick={from.reload}>没取到，重试</button> : children}</div>
      </div>
    </Tag>
  )
}

function Change({ pct }) {
  if (pct == null) return '较昨日同期 —'
  return <>较昨日同期<span className={pct > 0 ? 'up' : 'down'}>{pct > 0 ? '↑' : pct < 0 ? '↓' : ''}{num(Math.abs(pct), 1)}%</span></>
}

const RANGES = [['1', '今日'], ['7', '近 7 日'], ['30', '近 30 日']]

function LoadTrend({ curve }) {
  const [range, setRange] = useState('1')
  return (
    <Card title="用电负荷趋势" right={<Seg items={RANGES} value={range} onChange={setRange} />} id="home-load">
      {range === '1' ? <Plot from={curve} has={(d) => [d.today, d.yesterday].some((c) => c.items.some((i) => i.loadKw != null))} option={dayOption} />
        : <Peaks key={range} days={+range} />}
    </Card>
  )
}

function Peaks({ days }) {
  const daily = useLive(() => energyLoadDaily({ startDate: day(1 - days), endDate: day(1) }), { ms: 300_000 })
  return <Plot from={daily} has={(d) => d.items.some((i) => i.maxKw != null)} option={(d) => peakOption(d.items)} />
}

function Plot({ from: { data, error, reload }, has, option }) {
  const chart = useMemo(() => (data && has(data) ? option(data) : null), [data])
  if (error) return <ErrorBox error={error} onRetry={reload} />
  return <Loading on={!data} style={{ height: '100%' }}>{data && (chart ? <Chart option={chart} /> : <Empty />)}</Loading>
}

function Share({ more }) {
  const use = useLive(() => energyByCategory())
  return (
    <Card title="分项能耗" right={more && <More href="#/energy">详情</More>} id="home-share">
      <div className="hm-share">
        <Plot from={use} has={(d) => d.items.some((i) => i.energyKwh > 0)} option={(d) => shareOption(d.items)} />
        {use.data?.items.some((i) => i.energyKwh > 0) && (
          <ul>
            {use.data.items.map((i) => (
              <li key={i.category}><i style={{ background: CATEGORY_COLOR[i.category] }} />{i.categoryText}<b className="num">{num(i.sharePct, 1)}%</b></li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

function Alerts({ from: { data, error, reload }, link }) {
  const events = data?.events
  const today = day()
  return (
    <Card id="home-alerts" right={link && <More href="#/events">查看全部</More>}
      title={<>实时告警{events && <span className={'tag num ' + (events.openTotal ? 'red' : 'green')}>{events.openTotal}</span>}</>}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : !events ? <Loading on style={{ minHeight: 160 }} />
        : !events.latest.length ? <Empty icon="ShieldCheck" text="没有未归档的事件" /> : events.latest.map((e) => {
          const Tag = link ? 'a' : 'div'
          return (
            <Tag key={e.id} className="al" data-level={e.levelText} href={link ? '#/events/pending/' + e.id : undefined}>
              <CategoryIcon code={e.category} />
              <div className="grow">
                <div className="t">{e.title}</div>
                {e.place && <div className="p">{e.place}</div>}
              </div>
              <div className="tm">{shortTime(e.occurredAt, today)}<StatusTag code={e.status} text={e.statusText} /></div>
            </Tag>
          )
        })}
    </Card>
  )
}

const More = ({ href, children }) => <a className="link" href={href}>{children} <Icon name="ChevronRight" size={14} /></a>
