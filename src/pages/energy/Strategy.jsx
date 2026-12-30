import { useRef, useState } from 'react'
import { adoptStrategy } from '../../api/energy'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { Card, Confirm, Empty, ErrorBox, Loading, StatusTag, usePolling } from '../../components/base'
import Icon from '../../components/Icon'
import { num } from '../../format'
import { clock } from './charts'

const kw = (v) => (v == null ? '—' : num(v, 1) + ' kW')

/** 预计超出上限的，方案降完还差多少。不差返回 null */
const short = (s) => {
  if (s.forecastPeakKw == null || s.limitKw == null || s.expectedCutKw == null) return null
  const left = s.forecastPeakKw - s.limitKw - s.expectedCutKw
  return left > 0.05 ? left : null
}

/** 当天的削峰方案，新的在前。asking 是正要采纳的那一个，由页面管，曲线下面的“去处理”也能打开它 */
export default function Strategy({ list, control, asking, setAsking }) {
  const [picked, setPicked] = useState(null)
  const keyFor = useRef(newKeeper()).current
  const items = list.data?.items || []
  const s = items.find((i) => i.id === picked) || items[0]
  // 下发了还没回执的，隔 3 秒再看一眼
  usePolling(async () => {
    if (items.some((i) => i.actions.some((a) => a.status === 'SENT'))) await list.reload()
  }, 3000)
  return (
    <Card title="削峰方案" className="en-strategy" bodyStyle={{ display: 'flex', flexDirection: 'column' }}
      right={items.length > 1 && (
        <select className="inp en-pick" aria-label="选择方案" value={s.id} onChange={(e) => setPicked(e.target.value)}>
          {items.map((i) => <option key={i.id} value={i.id}>{clock(i.startAt)}–{clock(i.endAt)} {i.statusText}</option>)}
        </select>
      )}>
      {list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : (
        <Loading on={!list.data} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          {list.data && !s && <Empty text="暂无方案" />}
          {s && (
            <>
              <div className="en-plan-head">
                <div><b>{s.title}</b><span className="muted num">{clock(s.startAt)}–{clock(s.endAt)}</span></div>
                <StatusTag code={s.status} text={s.statusText} />
              </div>
              <div className="en-measures">
                {s.actions.map((a) => (
                  <div key={a.deviceId} className="en-measure">
                    <div className="grow">
                      <b>{a.deviceName}</b>
                      <div className="en-detail">{a.action}{a.failReason && <span className="en-risk">，{a.failReason}</span>}</div>
                    </div>
                    {a.status ? <StatusTag code={a.status} text={a.statusText} /> : <b className="en-cut num">{a.cutKw != null && '降 ' + kw(a.cutKw)}</b>}
                  </div>
                ))}
              </div>
              <div className="en-actions">
                <span>{s.status === 'FINISHED' ? '实际降了' : '预计能降'} <b className="num">{kw(s.status === 'FINISHED' ? s.actualCutKw : s.expectedCutKw)}</b>
                  {s.status !== 'FINISHED' && short(s) && <span className="en-risk">，不够，还差 <b className="num">{kw(short(s))}</b></span>}</span>
                {s.status === 'SUGGESTED' ? control && (
                  <button className="btn pri" onClick={() => setAsking(s)}><Icon name="ListChecks" size={16} />采纳方案</button>
                ) : s.adoptedByName && <span className="muted">{s.adoptedByName} {clock(s.adoptedAt)} 采纳</span>}
              </div>
            </>
          )}
        </Loading>
      )}
      {asking && (
        <Confirm title={`采纳“${asking.title}”`} okText="采纳并下发" onClose={() => setAsking(null)}
          onOk={async () => {
            await adoptStrategy(asking.id, {}, keyFor(asking.id))
            setAsking(null)
            toast('已下发', 'success')
            list.reload()
          }}>
          马上给 {asking.actions.length} 台设备下发指令：
          <ul className="en-orders">{asking.actions.map((a) => <li key={a.deviceId}>{a.deviceName}：{a.action}</li>)}</ul>
          {short(asking) && <p className="en-risk">降完还差 {kw(short(asking))}，要另外想办法。</p>}
        </Confirm>
      )}
    </Card>
  )
}
