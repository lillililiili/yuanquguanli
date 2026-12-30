// P07 事件历史：查已归档的事件，导出，下载归档包
import { useEffect, useState } from 'react'
import { exportEvents, listBuildings, listEvents } from '../../api/event'
import { go, toast } from '../../bus'
import { dateTime } from '../../format'
import { Card, Empty, ErrorBox, KeywordBox, Loading, Pager, useList, useSubmit } from '../../components/base'
import { can, useSession } from '../../session'
import Icon from '../../components/Icon'
import EventDetail from './EventDetail'
import { CATEGORIES, EventRow } from './parts'
import './events.css'

export const meta = { page: 'events', tab: 'history', name: '历史', order: 20, need: 'event:view' }

/** 页面上的两个日期都算在内，接口的结束时间不算，所以往后推一天 */
export function toParams({ from, to, ...rest }) {
  const next = to && dateTime(Date.parse(to + 'T00:00:00+08:00') + 86400000).slice(0, 10)
  return { ...rest, scope: 'ARCHIVED', startAt: from && from + 'T00:00:00+08:00', endAt: next && next + 'T00:00:00+08:00' }
}
const load = (q, signal) => listEvents(toParams(q), signal)

export default function History({ params }) {
  const list = useList(load, { pageSize: '10' })
  const { page, pageSize, ...filter } = list.query
  const { keyword, category, level, buildingId, closeType, from, to } = filter
  const [buildings, setBuildings] = useState([])
  const { permissions } = useSession()
  useEffect(() => {
    listBuildings().then(setBuildings, () => toast('楼栋没取到，请刷新页面', 'alarm'))
  }, [])
  const exporting = useSubmit(() => exportEvents(toParams(filter)))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])

  const pick = (name) => (e) => list.setFilter({ [name]: e.target.value })
  const searching = keyword || category || level || buildingId || closeType || from || to
  const id = params[0] || list.items[0]?.id
  return (
    <div className={'page ev-board' + (params[0] ? ' ev-opened' : '')}>
      <div className="ev-queue">
        <div className="card ev-list">
          <div className="ev-filters">
            <div className="row" style={{ flexWrap: 'wrap', gap: 5 }}>
              {[['', '全部'], ...CATEGORIES].map(([code, name]) => (
                <button key={code} className={'tag ' + ((category || '') === code ? 'green' : 'gray')} aria-pressed={(category || '') === code}
                  onClick={() => list.setFilter({ category: code })}>
                  {name}
                </button>
              ))}
            </div>
            <div className="ev-range">
              <input className="inp" type="date" aria-label="开始日期" max={to} value={from || ''} onChange={pick('from')} />
              <span>到</span>
              <input className="inp" type="date" aria-label="结束日期" min={from} value={to || ''} onChange={pick('to')} />
            </div>
            <div className="ev-picks">
              <select className="inp" aria-label="楼栋" value={buildingId || ''} onChange={pick('buildingId')}>
                <option value="">全部楼栋</option>
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select className="inp" aria-label="等级" value={level || ''} onChange={pick('level')}>
                <option value="">全部等级</option>
                <option value="URGENT">紧急</option>
                <option value="IMPORTANT">重要</option>
                <option value="NORMAL">一般</option>
              </select>
              <select className="inp" aria-label="归档方式" value={closeType || ''} onChange={pick('closeType')}>
                <option value="">含误报</option>
                <option value="HANDLED">正常处置</option>
                <option value="FALSE_ALARM">误报</option>
              </select>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <KeywordBox placeholder="标题 / 位置 / 编号" width="100%" value={keyword} onSearch={(v) => list.setFilter({ keyword: v })} />
              {can(permissions, 'data:export') && (
                <button className="btn ev-new" disabled={exporting.busy || !list.total} onClick={exporting.submit}>{exporting.busy ? '导出中…' : '导出'}</button>
              )}
            </div>
          </div>
          <div className="scroll ev-rows">
            {list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : (
              <Loading on={list.loading} style={{ minHeight: 120 }}>
                {list.items.map((e) => (
                  <EventRow key={e.id} e={e} on={e.id === id} onClick={() => go(`#/events/history/${e.id}?${location.hash.split('?')[1] || ''}`)} />
                ))}
                {!list.loading && !list.items.length && <Empty text={searching ? '没有找到' : '还没有归档的事件'} />}
              </Loading>
            )}
          </div>
          {list.total > 0 && <div style={{ padding: '0 12px 10px' }}><Pager pg={list.pager} compact /></div>}
        </div>
      </div>
      <div className="ev-main">
        <button className="btn ev-back" onClick={() => go('#/events/history?' + (location.hash.split('?')[1] || ''))}><Icon name="ChevronLeft" />全部事件</button>
        {id ? <EventDetail key={id} id={id} /> : <Card title="事件详情"><Empty text="没有选中的事件" /></Card>}
      </div>
    </div>
  )
}
