// P06 事件待处理
import { useCallback, useEffect, useRef, useState } from 'react'
import { countEvents, listEvents, readAbout } from '../../api/event'
import { subscribe } from '../../api/push'
import { go, toast } from '../../bus'
import { Card, Empty, ErrorBox, KeywordBox, Loading, Pager, useList } from '../../components/base'
import { dateTime } from '../../format'
import { can, useSession } from '../../session'
import Icon from '../../components/Icon'
import EventDetail from './EventDetail'
import RegisterEvent from './RegisterEvent'
import { CATEGORIES, EventRow, OPEN_STAGES } from './parts'
import './events.css'

export const meta = { page: 'events', tab: 'pending', name: '待处理', order: 10, need: 'event:view' }

/** 带 day 时看那一天的全部事件，归档了的也算；平时只看没归档的 */
const range = (day) => (day ? { startAt: day + 'T00:00:00+08:00', endAt: dateTime(Date.parse(day + 'T00:00:00+08:00') + 86400000).slice(0, 10) + 'T00:00:00+08:00' } : { scope: 'OPEN' })
const loadOpen = ({ day, ...q }, signal) => listEvents({ ...q, ...range(day) }, signal)

export default function Pending({ params }) {
  const list = useList(loadOpen, { pageSize: '10' })
  const { keyword, category, status, day } = list.query
  const [counts, setCounts] = useState(null)
  const [turn, setTurn] = useState(0)
  const [adding, setAdding] = useState(false)
  const { permissions } = useSession()

  useEffect(() => {
    const abort = new AbortController()
    countEvents({ ...range(day), keyword, category }, abort.signal).then(setCounts, () => abort.signal.aborted || setCounts(null))
    return () => abort.abort()
  }, [keyword, category, day, turn])

  const refresh = useCallback(() => {
    list.reload()
    setTurn((n) => n + 1)
  }, [list.reload])
  // 几条推送连着来，只刷新一次
  const timer = useRef(null)
  useEffect(() => {
    const later = () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(refresh, 300)
    }
    const stop = subscribe('event', later, later)
    return () => {
      clearTimeout(timer.current)
      stop()
    }
  }, [refresh])

  const select = (id) => go(`#/events/pending/${id}?${location.hash.split('?')[1] || ''}`)
  // 没点选时默认看第一条，并且一直看它。不然来了新事件，正在填的内容会被换掉
  const [first, setFirst] = useState(null)
  const top = list.items[0]?.id
  useEffect(() => {
    if (!first && top) setFirst(top)
  }, [first, top])
  const id = params[0] || first
  const stages = [...OPEN_STAGES, ['ARCHIVED', '已归档']].filter(([code]) => counts?.byStatus[code] || code === status)
  useEffect(() => {
    if (params[0]) readAbout('event', params[0])
  }, [params[0]])
  const toggle = (name, value) => list.setFilter({ [name]: list.query[name] === value ? '' : value })

  return (
    <div className={'page ev-board' + (params[0] ? ' ev-opened' : '')}>
      <div className="ev-queue">
        <div className="card ev-list">
          <div className="ev-filters">
            {day && (
              <div className="row ev-day"><b className="grow num">{day} 的全部事件</b>
                <button className="link-btn" onClick={() => list.setFilter({ day: '', status: '' })}>只看待处理</button></div>
            )}
            {stages.length > 0 && (
              <div className="ev-stages" aria-label="各环节事件数">
                {stages.map(([code, name]) => (
                  <button key={code} data-stage={code} className={status === code ? 'on' : ''} aria-pressed={status === code}
                    onClick={() => toggle('status', code)}>
                    <i />{name} <b className="num">{counts?.byStatus[code] ?? '—'}</b>
                  </button>
                ))}
              </div>
            )}
            <div className="row" style={{ flexWrap: 'wrap', gap: 5 }}>
              {[['', '全部'], ...CATEGORIES].map(([code, name]) => (
                <button key={code} className={'tag ' + ((category || '') === code ? 'green' : 'gray')} aria-pressed={(category || '') === code}
                  onClick={() => list.setFilter({ category: code })}>
                  {name}
                </button>
              ))}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <KeywordBox placeholder="标题 / 位置 / 编号" width="100%" value={keyword} onSearch={(v) => list.setFilter({ keyword: v })} />
              {can(permissions, 'event:dispatch') && <button className="btn pri ev-new" onClick={() => setAdding(true)}>登记事件</button>}
            </div>
          </div>
          <div className="scroll ev-rows">
            {list.error ? <ErrorBox error={list.error} onRetry={refresh} /> : (
              <Loading on={list.loading && !list.items.length} style={{ minHeight: 120 }}>
                {list.items.map((e) => <EventRow key={e.id} e={e} on={e.id === id} onClick={() => select(e.id)} />)}
                {!list.loading && !list.items.length && <Empty text={keyword || category || status ? '没有找到' : '没有待处理的事件'} />}
              </Loading>
            )}
          </div>
          {list.total > 0 && <div style={{ padding: '0 12px 10px' }}><Pager pg={list.pager} compact /></div>}
        </div>
      </div>
      <div className="ev-main">
        <button className="btn ev-back" onClick={() => go('#/events/pending?' + (location.hash.split('?')[1] || ''))}><Icon name="ChevronLeft" />全部事件</button>
        {id ? <EventDetail key={id} id={id} onChanged={refresh} /> : <Card title="事件详情"><Empty text="没有选中的事件" /></Card>}
      </div>
      {adding && (
        <RegisterEvent
          onClose={() => setAdding(false)}
          onSaved={(e) => {
            setAdding(false)
            toast('已登记 ' + e.eventNo, 'success')
            refresh()
            select(e.id)
          }}
        />
      )}
    </div>
  )
}
