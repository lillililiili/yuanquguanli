import { useState } from 'react'
import { Confirm, DetailModal, Empty, ErrorBox, Loading, StatusTag } from '../../components/base'
import { deleteDevice, getDevice } from '../../api/asset'
import { latest } from '../../api/iot'
import { dateTime, num, text } from '../../format'
import { can, useSession } from '../../session'
import { useLoad } from '../power/useLoad'
import EditDevice from './EditDevice'
import EditPoints from './EditPoints'
import Trend from './Trend'
import { isNumber, live, normal, offset, place, reading } from './reading'

/** 一台设备：档案、当前读数、曲线。管理员在这里改 */
export default function DeviceDetail({ id, onClose, onChanged, onDeleted }) {
  const { permissions } = useSession()
  const { data, error, reload } = useLoad(() => Promise.all([getDevice(id), latest(id)]).then(([d, now]) => ({ d, now })), [id])
  const [pointId, setPointId] = useState(null)
  const [dialog, setDialog] = useState(null)
  const close = () => setDialog(null)
  const saved = () => {
    close()
    reload()
    onChanged()
  }
  if (!data) {
    return (
      <DetailModal title="设备" icon="Box" onClose={onClose}>
        {error ? <ErrorBox error={error} onRetry={reload} /> : <Loading on style={{ minHeight: 200 }} />}
      </DetailModal>
    )
  }
  const { d, now } = data
  if (dialog === 'edit') return <EditDevice device={d} onClose={close} onSaved={saved} />
  if (dialog === 'points') return <EditPoints device={d} onClose={close} onSaved={saved} />
  if (dialog === 'delete') {
    return (
      <Confirm title={`停用“${d.name}”`} okText="停用" danger onClose={close}
        onOk={async () => {
          await deleteDevice(id)
          onDeleted()
        }}>
        停用后不再显示，也不再收读数。以前的事件、工单和读数都留着。
      </Confirm>
    )
  }
  const point = now.points.find((p) => p.pointId === pointId) || now.points.find(isNumber)
  const facts = [
    ['资产编号', d.assetNo], ['点位编号', d.pointCode], ['类型', d.categoryText], ['子系统', d.subsystemName], ['位置', place(d)],
    ['型号', d.model], ['厂家', d.manufacturer], ['出厂编号', d.serialNo], ['投运日期', d.commissionedOn],
    ['最近维保', d.lastMaintainedAt && dateTime(d.lastMaintainedAt).slice(0, 10)], ['重点设备', d.isKey ? '是' : '否'],
    ['远程控制', d.controllable ? '可以' : '不可以'],
    ['健康度', d.healthScore == null ? null : `${num(d.healthScore)} 分，${dateTime(d.healthScoredAt).slice(5, 16)}`],
    ...(d.healthNote ? [['模型诊断', d.healthNote]] : []), ...Object.entries(d.ratedParams || {}).map(([k, v]) => [k, String(v)]),
  ]
  return (
    <DetailModal title={d.name} icon="Box" onClose={onClose}>
      <div className="row" style={{ marginBottom: 12 }}>
        <StatusTag code={now.displayStatus} text={now.displayStatusText} />
        <span className="muted">{now.lastCollectedAt ? '最近读数 ' + dateTime(now.lastCollectedAt) : '还没有收到过读数'}</span>
        {can(permissions, 'system:manage') && (
          <div className="row" style={{ marginLeft: 'auto', gap: 8 }}>
            <button className="btn" onClick={() => setDialog('edit')}>修改</button>
            <button className="btn" onClick={() => setDialog('points')}>配测点</button>
            <button className="btn" onClick={() => setDialog('delete')}>停用</button>
          </div>
        )}
      </div>
      <dl className="dv-facts">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{text(v)}</dd></div>)}
      </dl>
      {now.points.length === 0 ? <Empty text="还没有配测点" /> : (
        <div className="dv-readings">
          <table className="tbl dense">
            <thead><tr><th>测点</th><th>读数</th><th>正常范围</th><th>时间</th></tr></thead>
            <tbody>
              {now.points.map((p) => {
                const r = reading(p, d.category)
                const off = live(now.displayStatus) && offset(p)
                return (
                  <tr key={p.pointId} className={(isNumber(p) ? 'hov' : '') + (p === point ? ' sel' : '')} onClick={isNumber(p) ? () => setPointId(p.pointId) : undefined}>
                    <td>{isNumber(p) ? <button className="link-btn">{p.name}</button> : p.name}</td>
                    <td className={off ? 'dv-off' : ''}>{r.value} {r.unit}{off && ` ${off}`}</td>
                    <td>{normal(p) || '—'}</td>
                    <td className="num">{p.collectedAt ? dateTime(p.collectedAt).slice(5, 16) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {point && <div style={{ height: 260, display: 'flex' }}><Trend key={point.pointId} point={point} at={null} /></div>}
        </div>
      )}
    </DetailModal>
  )
}
