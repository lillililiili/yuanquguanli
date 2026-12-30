import { useMemo, useState } from 'react'
import './Energy.css'
import { carbonDaily, energyByCategory, energyFlow, energyHourly, energyLoadCurve, energySummary, listStrategies } from '../../api/energy'
import { powerSummary } from '../../api/power'
import { can, useSession } from '../../session'
import { change, dateTime, num } from '../../format'
import { Bar, Card, Empty, ErrorBox, Loading, usePolling } from '../../components/base'
import Chart from '../../components/Chart'
import KpiCard from '../power/KpiCard'
import { today } from '../power/StoragePlans'
import { useLoad } from '../power/useLoad'
import Parts from './Parts'
import Strategy from './Strategy'
import { CATEGORY_COLOR, carbonOption, clock, flowOption, hourlyOption, loadOption, peakAhead } from './charts'

export const meta = { page: 'energy', tab: 'overview', name: '能源管理', order: 10, need: 'energy:view' }

const MINUTE = 60_000

export default function Energy() {
  const { permissions } = useSession()
  const [asking, setAsking] = useState(null)
  const [parts, setParts] = useState(null) // load / use / carbon
  const live = useLoad(powerSummary)
  const sum = useLoad(() => energySummary())
  const curve = useLoad(() => energyLoadCurve().then((data) => ({ ...data, date: today() })))
  const strategies = useLoad(() => listStrategies({ date: today(), pageSize: 20 }))
  const use = useLoad(() => Promise.all([energyByCategory(), energyHourly(), energyFlow()]).then(([total, hours, flow]) => ({ total, hours, flow })))
  const carbon = useLoad(() => carbonDaily())
  const refresh = () => Promise.all([sum, curve, strategies, use, carbon].map((x) => x.reload()))
  usePolling(live.reload, MINUTE)
  usePolling(refresh, MINUTE * 5)

  const s = sum.data
  const names = use.data?.total.items.map((i) => [i.category, i.categoryText])
  const control = can(permissions, 'device:control')
  const suggested = control && strategies.data?.items.find((i) => i.status === 'SUGGESTED')
  return (
    <div className="page en-page">
      <div className="kpis en-kpis">
        <KpiCard icon="Activity" grad="linear-gradient(135deg,#6aa8ff,#3c6fe8)" label="实时负荷" value={num(live.data?.loadKw, 1)} unit="kW"
          sub={live.error ? live.error.message : live.data?.dataAt && '更新于 ' + clock(live.data.dataAt)} onClick={() => setParts('load')} />
        <KpiCard icon="Zap" grad="linear-gradient(135deg,#3fd3a0,#0a9f7c)" label="今日用电量" value={num(s?.energyKwh, 1)} unit="kWh"
          sub={sum.error ? sum.error.message : s?.changePct != null ? <Change value={s.changePct} />
            : s?.energyKwh != null && s.quality === 'MISSING' && '有一段没测到'} onClick={() => setParts('use')} />
        <KpiCard icon="Leaf" grad="linear-gradient(135deg,#8ee08a,#2fb36a)" label="今日碳排放" value={num(s?.carbonKg == null ? null : s.carbonKg / 1000, 2)}
          unit="t" sub={s?.carbonFactor != null && `每度电 ${num(s.carbonFactor, 3)} kg`} onClick={() => setParts('carbon')} />
      </div>
      {parts && <Parts of={parts} live={live} sum={sum} use={use} onClose={() => setParts(null)} />}
      <div className="en-main">
        <LoadCard curve={curve} onHandle={suggested ? () => setAsking(suggested) : null} />
        <Strategy list={strategies} control={control} asking={asking} setAsking={setAsking} />
      </div>
      <div className="en-analysis">
        <Plot title="逐时用电" sub="kWh" load={use} has={(d) => d.hours.items.some((i) => i.energyKwh != null)} option={(d) => hourlyOption(d.hours.items, names)} />
        <Plot title="用电流向" sub="kWh" load={use} has={(d) => d.flow.items.length || d.flow.buildings.some((b) => b.energyKwh > 0)}
          option={(d) => flowOption(d.flow, names)} />
        <Plot title="近 7 日碳排放" load={carbon} has={(d) => d.items.some((i) => i.carbonKg != null)} option={(d) => carbonOption(d.items)}
          foot={(d) => (d.targetT == null ? <span>本月目标 —</span>
            : <><span>本月已用 {num(d.usedT, 1)} t，目标 {num(d.targetT, 1)} t</span><b className="num">{d.usedT == null ? '—' : num((d.usedT / d.targetT) * 100, 1) + '%'}</b></>)} />
        <Balance load={use} diff={s?.balanceDiffKwh} />
      </div>
    </div>
  )
}

const Change = ({ value }) => <>较昨日同期 <b className="num">{change(value)}</b></>

function LoadCard({ curve, onHandle }) {
  const { data, error, reload } = curve
  const option = useMemo(() => data && loadOption(data, data.date), [data])
  const peak = peakAhead(data)
  const over = peak && data.limitKw != null ? peak.forecastKw - data.limitKw : null
  return (
    <Card title="园区负荷" sub={data?.forecast ? '预测更新于 ' + dateTime(data.forecast.generatedAt).slice(5, 16) : ''}
      right={data && !data.forecast && <span className="tag gray">暂无预测</span>} bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ flex: 1, minHeight: 0 }}>
          {data && (data.forecast || data.items.some((i) => i.loadKw != null) ? <Chart option={option} /> : <Empty />)}
        </Loading>
      )}
      {peak && (
        <div className={'en-peak' + (over > 0 ? ' over' : '')}>
          <span><b className="num">{clock(peak.time)}</b> {over > 0 ? '预计超上限' : '预计最高'} <b className="num">{num(over > 0 ? over : peak.forecastKw, 1)} kW</b></span>
          {over > 0 && onHandle && <button className="btn" onClick={onHandle}>去处理</button>}
        </div>
      )}
    </Card>
  )
}

function Plot({ title, sub, load: { data, error, reload }, has, option, foot }) {
  const chart = useMemo(() => (data && has(data) ? option(data) : null), [data])
  return (
    <Card title={title} sub={sub} bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ flex: 1, minHeight: 0 }}>{data && (chart ? <Chart option={chart} /> : <Empty />)}</Loading>
      )}
      {data && foot && <div className="en-note">{foot(data)}</div>}
    </Card>
  )
}

function Balance({ load: { data, error, reload }, diff }) {
  const { total, flow } = data || {}
  return (
    <Card title="总表和分项核对" sub="kWh" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {data && (
            <>
              <div className="en-total">
                <div><span>总表</span><strong className="num">{num(flow.totalKwh, 1)}</strong></div>
                <div><span>分项合计</span><strong className="num">{num(total.totalKwh, 1)}</strong></div>
              </div>
              <div className="en-list">
                {total.items.map((i) => (
                  <div key={i.category} className="en-line">
                    <span>{i.categoryText}</span>
                    <Bar v={i.sharePct || 0} color={CATEGORY_COLOR[i.category]} />
                    <span className="num">{i.sharePct == null ? '—' : num(i.sharePct, 1) + '%'}</span>
                    <b className="num">{num(i.energyKwh, 1)}</b>
                  </div>
                ))}
              </div>
              <div className="en-note"><span>差额{diff > 0 ? '（没装分表的用电和线路损耗）' : diff < 0 ? '（分项比总表多，要查电表）' : ''}</span><b className="num">{num(diff, 1)}</b></div>
            </>
          )}
        </Loading>
      )}
    </Card>
  )
}
