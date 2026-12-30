import { Bar, DetailModal, Empty, ErrorBox, Loading } from '../../components/base'
import { num } from '../../format'

/** 实时负荷由谁供 */
function Load({ d }) {
  const rows = [['电网', d.gridKw], ['光伏', d.pvKw], [d.storageKw < 0 ? '储能充电' : '储能放电', d.storageKw]]
  return <Table head={['来自', 'kW']} rows={rows.map(([name, v]) => [name, num(v, 1)])} total={['负荷', num(d.loadKw, 1)]} />
}

/** 各楼用了多少。rate 是每度电折算多少 */
function Buildings({ flow, total, rate, digits, unit }) {
  const known = flow.buildings.filter((b) => b.energyKwh != null)
  const rest = total == null ? null : total - known.reduce((n, b) => n + Number(b.energyKwh), 0)
  const line = (name, kwh) => [name, total > 0 && kwh != null ? <Bar v={Math.max(0, Math.min(100, (kwh / total) * 100))} /> : '', num(kwh == null ? null : kwh * rate, digits)]
  return (
    <Table head={['楼栋', '', unit]} total={['园区', '', num(total == null ? null : total * rate, digits)]}
      rows={[...flow.buildings.map((b) => (b.metered ? line(b.buildingName, b.energyKwh) : [b.buildingName, '', '未装表'])), ...(rest > 0.05 ? [line('没分到楼栋的', rest)] : [])]} />
  )
}

function Table({ head, rows, total }) {
  const cells = (r) => r.map((c, i) => <td key={i} className={i === r.length - 1 ? 'num' : ''}>{c}</td>)
  return (
    <table className="tbl en-parts">
      <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((r) => <tr key={r[0]}>{cells(r)}</tr>)}
        <tr className="en-sum">{cells(total)}</tr>
      </tbody>
    </table>
  )
}

const TITLES = { load: ['实时负荷', 'Activity'], use: ['今日用电量', 'Zap'], carbon: ['今日碳排放', 'Leaf'] }

/** 点数字卡看它由什么组成 */
export default function Parts({ of, live, sum, use, onClose }) {
  const [title, icon] = TITLES[of]
  const from = of === 'load' ? [live] : [sum, use]
  const bad = from.find((x) => x.error)
  const ready = from.every((x) => x.data)
  const s = sum.data
  return (
    <DetailModal title={title} icon={icon} onClose={onClose}>
      {bad ? <ErrorBox error={bad.error} onRetry={() => from.forEach((x) => x.reload())} /> : (
        <Loading on={!ready} style={{ minHeight: 160 }}>
          {ready && (of === 'load' ? <Load d={live.data} />
            : s.energyKwh == null ? <Empty />
              : of === 'use' ? <Buildings flow={use.data.flow} total={s.energyKwh} rate={1} digits={1} unit="kWh" />
                : (
                  <>
                    <p className="en-how num">{num(s.energyKwh, 1)} kWh × {num(s.carbonFactor, 4)} kg/kWh = {num(s.carbonKg, 1)} kg</p>
                    <Buildings flow={use.data.flow} total={s.energyKwh} rate={s.carbonFactor} digits={1} unit="kg" />
                  </>
                ))}
        </Loading>
      )}
    </DetailModal>
  )
}
