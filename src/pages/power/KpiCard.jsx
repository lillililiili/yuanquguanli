import Icon from '../../components/Icon'

/** 顶部数字卡。给了 onClick 才能点 */
export default function KpiCard({ icon, grad, label, value, unit, sub, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag className={'card kpi pw-kpi' + (onClick ? ' can' : '')} onClick={onClick} title={onClick && '看组成'}>
      <div className="ic" style={{ background: grad }}><Icon name={icon} size={27} /></div>
      <div className="grow">
        <div className="lb">{label}</div>
        <div className="v num">{value}<small>{unit}</small></div>
        {sub && <div className="s">{sub}</div>}
      </div>
    </Tag>
  )
}
