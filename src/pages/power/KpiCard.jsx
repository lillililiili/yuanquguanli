import Icon from '../../components/Icon'

/** 顶部数字卡，样子照旧页面。只显示，不能点 */
export default function KpiCard({ icon, grad, label, value, unit, sub }) {
  return (
    <div className="card kpi pw-kpi">
      <div className="ic" style={{ background: grad }}><Icon name={icon} size={27} /></div>
      <div className="grow">
        <div className="lb">{label}</div>
        <div className="v num">{value}<small>{unit}</small></div>
        {sub && <div className="s">{sub}</div>}
      </div>
    </div>
  )
}
