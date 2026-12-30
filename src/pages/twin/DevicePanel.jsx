import { useEffect, useState } from 'react'
import { exportReadings, latest } from '../../api/iot'
import Icon from '../../components/Icon'
import { Empty, ErrorBox, Loading, StatusTag, usePolling, useSubmit } from '../../components/base'
import { toast } from '../../bus'
import { dateTime } from '../../format'
import { can, useSession } from '../../session'
import Trend from '../ops/Trend'
import { iconOf } from '../ops/icons'
import { isNumber, live, normal, offset, reading } from '../ops/reading'
import Controls, { commandsOf } from './Controls'

/** 一台设备：读数、曲线、远程操作 */
export default function DevicePanel({ device: d }) {
  const { permissions } = useSession()
  const [now, setNow] = useState({ data: null, error: null })
  const [pointId, setPointId] = useState(null)
  const load = () => latest(d.id).then((data) => setNow({ data, error: null }), (error) => setNow({ data: null, error }))
  usePolling(load, 10_000)
  const exporting = useSubmit(() => exportReadings(d.id))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  const { data, error } = now
  const points = data?.points || []
  const numbers = points.filter(isNumber)
  const online = live(data?.displayStatus)
  const point = numbers.find((p) => p.pointId === pointId) || (online && numbers.find(offset)) || numbers[0]
  return (
    <div className="tw-device">
      <div className="row">
        <span className={'fl-type ' + d.tone}><Icon name={iconOf(d.category)} size={20} /></span>
        <div className="grow"><b>{d.name}</b><small>{d.categoryText} · {d.assetNo}</small></div>
        <StatusTag code={data?.displayStatus || d.displayStatus} text={data?.displayStatusText || d.displayStatusText} />
      </div>
      {error ? <ErrorBox error={error} onRetry={load} /> : (
        <Loading on={!data} style={{ minHeight: 100 }}>
          {data && !points.length && <Empty text="还没有配测点" />}
          {point && <div className="tw-trend"><Trend key={point.pointId} point={point} at={point.collectedAt} start="h24" /></div>}
          <div className="tw-points">
            {points.map((p) => {
              const r = reading(p, d.category)
              const off = online && offset(p)
              const body = <><span>{p.name}{off && <em>{off}</em>}</span><b className={off ? 'dv-off' : ''}>{r.value} <small>{r.unit}</small></b>{normal(p) && <small>正常 {normal(p)}</small>}</>
              return isNumber(p)
                ? <button key={p.pointId} aria-pressed={p === point} onClick={() => setPointId(p.pointId)}>{body}</button>
                : <div key={p.pointId}>{body}</div>
            })}
          </div>
          {data?.lastCollectedAt && <p className="muted tw-time">最近读数 {dateTime(data.lastCollectedAt)}</p>}
          {numbers.length > 0 && can(permissions, 'data:export') && (
            <button className="btn tw-export" title="最近 24 小时，每小时一行" disabled={exporting.busy} onClick={exporting.submit}>
              <Icon name="Download" size={15} />{exporting.busy ? '导出中…' : '导出数据'}
            </button>
          )}
        </Loading>
      )}
      {data && d.controllable && commandsOf(d.category) && can(permissions, 'device:control') && (
        <Controls device={d} points={points} online={online} onDone={load} />
      )}
    </div>
  )
}
