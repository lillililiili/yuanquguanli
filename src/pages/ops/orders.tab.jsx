// P12 工单
import { useCallback, useEffect, useState } from 'react'
import { countOrders, exportOrders, listOrders, orderTeam } from '../../api/work'
import { go, toast } from '../../bus'
import { dateTime, num, text } from '../../format'
import { Card, DataTable, Empty, ErrorBox, FilterBar, KeywordBox, Loading, Seg, StatusTag, useList, useSubmit } from '../../components/base'
import { can, useSession } from '../../session'
import CreateOrder from './CreateOrder'
import OrderDetail from './OrderDetail'
import { TYPES, TypeIcon } from './parts'
import './ops.css'

export const meta = { page: 'ops', tab: 'orders', name: '工单', order: 20, need: 'ops:view' }

const STATUS = [['', '全部'], ['PENDING_ACCEPT', '待接单'], ['PROCESSING', '处理中'], ['COMPLETED', '已完成'], ['CLOSED', '已关闭']]

/** 页面上选的“今日”“近 7 日”换成接口要的开始时间，按北京时间 */
function toParams({ range, ...rest }) {
  const days = { today: 0, week: 6 }[range]
  if (days === undefined) return rest
  return { ...rest, startAt: dateTime(Date.now() - days * 86400000).slice(0, 10) + 'T00:00:00+08:00' }
}
const load = (q, signal) => listOrders(toParams(q), signal)

export default function Orders({ params }) {
  const list = useList(load, { pageSize: '10' })
  const { keyword, type, status, assigneeId, range } = list.query
  const [counts, setCounts] = useState(null)
  const [team, setTeam] = useState({ items: null, error: null })
  const [turn, setTurn] = useState(0)
  const [adding, setAdding] = useState(false)
  const { permissions } = useSession()
  const id = params[0]

  useEffect(() => {
    const abort = new AbortController()
    countOrders(toParams({ keyword, type, assigneeId, range }), abort.signal).then(setCounts, () => abort.signal.aborted || setCounts(null))
    return () => abort.abort()
  }, [keyword, type, assigneeId, range, turn])
  useEffect(() => {
    const abort = new AbortController()
    orderTeam(abort.signal).then(
      (items) => setTeam({ items, error: null }),
      (error) => abort.signal.aborted || setTeam({ items: null, error }),
    )
    return () => abort.abort()
  }, [turn])

  const refresh = useCallback(() => {
    list.reload()
    setTurn((n) => n + 1)
  }, [list.reload])
  const show = (next) => go(`#/ops/orders${next ? '/' + next : ''}?${location.hash.split('?')[1] || ''}`)
  const exporting = useSubmit(() => exportOrders(toParams({ keyword, type, status, assigneeId, range })))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])

  const columns = [
    {
      title: '工单',
      render: (o) => (
        <div className="wo-name">
          <TypeIcon code={o.type} />
          <div><button className="wo-title" onClick={() => show(o.id)}>{o.title}</button><small>{o.orderNo} · {o.typeText}</small></div>
        </div>
      ),
    },
    { title: '设备和位置', render: (o) => <>{text(o.deviceName || o.location)}{o.deviceName && o.location && <small className="wo-sub">{o.location}</small>}</> },
    { title: '负责人', width: 80, key: 'assigneeName' },
    { title: '创建时间', width: 116, render: (o) => <span className="num">{dateTime(o.createdAt).slice(5, 16)}</span> },
    { title: '用时', width: 90, render: (o) => (o.durationMinutes == null ? '—' : num(o.durationMinutes) + ' 分钟') },
    { title: '状态', width: 86, render: (o) => <StatusTag code={o.status} text={o.statusText} /> },
  ]
  return (
    <div className="page wo-row">
      <Card title="工单" className="wo-panel"
        right={counts?.avgMinutes != null && <span className="wo-avg">平均用时 <b className="num">{num(counts.avgMinutes, 1)}</b> 分钟</span>}>
        <div className="wo-bar">
          <div className="wo-tabs" role="group" aria-label="工单状态">
            {STATUS.map(([code, name]) => (
              <button key={code} aria-pressed={(status || '') === code} onClick={() => list.setFilter({ status: code })}>
                {name} <span className="num">{(code ? counts?.byStatus[code] : counts?.total) ?? '—'}</span>
              </button>
            ))}
          </div>
        </div>
        <FilterBar
          right={
            <>
              {can(permissions, 'data:export') && (
                <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>{exporting.busy ? '导出中…' : '导出'}</button>
              )}
              {can(permissions, 'event:dispatch') && <button className="btn pri" onClick={() => setAdding(true)}>新建工单</button>}
            </>
          }
        >
          <Seg items={[['', '全部'], ['today', '今日'], ['week', '近 7 日']]} value={range || ''} onChange={(v) => list.setFilter({ range: v })} />
          <select className="inp" aria-label="类型" value={type || ''} onChange={(e) => list.setFilter({ type: e.target.value })}>
            <option value="">全部类型</option>
            {TYPES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <KeywordBox placeholder="工单号 / 名称 / 设备 / 负责人" width={220} value={keyword} onSearch={(v) => list.setFilter({ keyword: v })} />
        </FilterBar>
        <DataTable list={list} columns={columns} empty={keyword || type || status || assigneeId || range ? '没有找到' : '还没有工单'} />
      </Card>
      <Card title="处置人员" className="wo-team">
        {team.error ? <ErrorBox error={team.error} onRetry={refresh} /> : (
          <Loading on={!team.items} style={{ minHeight: 80 }}>
            {team.items?.map((p) => (
              <button key={p.id} className="wo-person" aria-pressed={assigneeId === p.id} title={assigneeId === p.id ? '看全部工单' : `只看${p.realName}的工单`}
                onClick={() => list.setFilter({ assigneeId: assigneeId === p.id ? '' : p.id })}>
                <span className="wo-avatar">{p.realName[0]}</span>
                <span className="wo-pinfo"><strong>{p.realName}</strong><span>{p.departmentName}</span></span>
                <span className="wo-workload">
                  <span className={p.openCount ? 'busy' : ''}>{p.openCount ? `手上 ${p.openCount} 单` : '空闲'}</span>
                  {p.doneToday > 0 && <small>今日完成 {p.doneToday} 单</small>}
                </span>
              </button>
            ))}
            {team.items && !team.items.length && <Empty text="还没有能接单的人" />}
          </Loading>
        )}
      </Card>
      {id && <OrderDetail key={id} id={id} team={team.items} onClose={() => show(null)} onChanged={refresh} />}
      {adding && (
        <CreateOrder team={team.items} onClose={() => setAdding(false)}
          onSaved={(o) => {
            setAdding(false)
            toast(`已派给${o.assigneeName}`, 'success')
            refresh()
          }} />
      )}
    </div>
  )
}
