// 操作日志：谁、什么时候、从哪、对什么做了什么、成功没有
import { useEffect, useState } from 'react'
import { exportOperationLogs, listOperationLogs, logModules } from '../../api/system'
import { toast } from '../../bus'
import { can, useSession } from '../../session'
import { dateTime } from '../../format'
import { Card, DataTable, FilterBar, KeywordBox, StatusTag, useList, useSubmit } from '../../components/base'

export const meta = { page: 'system', tab: 'logs', name: '操作日志', order: 40, need: 'system:manage' }

/** 页面上选的是日期，接口要的是时刻，结束那天整天都算 */
export function toParams({ startDate, endDate, ...rest }) {
  const at = (day, add) => (day ? new Date(Date.parse(day + 'T00:00:00+08:00') + add).toISOString() : '')
  return { ...rest, startAt: at(startDate, 0), endAt: at(endDate, 86_400_000) }
}

const load = (query, signal) => listOperationLogs(toParams(query), signal)

export default function Logs() {
  const { permissions } = useSession()
  const list = useList(load)
  const { page, pageSize, ...filter } = list.query
  const [modules, setModules] = useState([])
  useEffect(() => {
    logModules().then(setModules, () => toast('模块没取到，请刷新页面', 'alarm'))
  }, [])
  const exporting = useSubmit(() => exportOperationLogs(toParams(filter)))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  const set = (key) => (e) => list.setFilter({ [key]: e.target.value })

  const columns = [
    { title: '时间', width: 170, render: (r) => dateTime(r.createdAt) },
    { title: '用户', width: 170, render: (r) => [r.realName, r.username].filter(Boolean).join(' ') || '—' },
    { title: '模块', width: 100, render: (r) => <span className="tag gray">{r.moduleText}</span> },
    { title: '操作', width: 130, key: 'action' },
    { title: '对象', width: 180, render: (r) => r.targetNo || '—' },
    { title: '说明', render: (r) => r.detail || '—' },
    { title: '来源 IP', width: 130, key: 'clientIp' },
    { title: '结果', width: 70, render: (r) => <StatusTag code={r.succeeded ? 'SUCCEEDED' : 'FAILED'} text={r.succeededText} /> },
  ]
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="操作日志" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar
          right={
            can(permissions, 'data:export') && (
              <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>
                {exporting.busy ? '导出中…' : '导出'}
              </button>
            )
          }
        >
          <input className="inp" type="date" aria-label="开始日期" max={filter.endDate} value={filter.startDate || ''} onChange={set('startDate')} />
          <span className="muted">至</span>
          <input className="inp" type="date" aria-label="结束日期" min={filter.startDate} value={filter.endDate || ''} onChange={set('endDate')} />
          <select className="inp" aria-label="模块" value={filter.module || ''} onChange={set('module')}>
            <option value="">全部模块</option>
            {modules.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
          </select>
          <select className="inp" aria-label="结果" value={filter.succeeded || ''} onChange={set('succeeded')}>
            <option value="">全部结果</option>
            <option value="true">成功</option>
            <option value="false">失败</option>
          </select>
          <KeywordBox placeholder="用户 / 操作 / 对象" value={filter.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} empty="没有找到" />
      </Card>
    </div>
  )
}
