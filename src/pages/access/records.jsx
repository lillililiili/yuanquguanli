// 通行记录：查询、导出、看单条
import { useEffect } from 'react'
import { exportRecords, listGates, listRecords } from '../../api/access'
import { toast } from '../../bus'
import { DataTable, DetailModal, FilterBar, KeywordBox, Modal, useList, useSubmit } from '../../components/base'
import { dateTime, text } from '../../format'
import { can, useSession } from '../../session'
import { Tag, range, today, useData, who } from './shared'

// 页面上的“对象”一栏对应接口的两个参数
const toParams = ({ date, hour, subject, ...q }) => ({
  ...q,
  ...range(date, hour),
  subjectType: subject === 'VISITOR' ? 'PERSON' : subject,
  visitorOnly: subject === 'VISITOR' ? true : undefined,
})

export function RecordsModal({ onPick, onClose }) {
  const { permissions } = useSession()
  const gates = useData(listGates, [])
  const list = useList((q, signal) => listRecords(toParams(q), signal), { date: today() })
  const q = list.query
  const exporting = useSubmit(() => exportRecords(toParams({ ...q, page: '', pageSize: '' })))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  const set = (k) => (e) => list.setFilter({ [k]: e.target.value })

  const columns = [
    { title: '时间', width: 170, render: (r) => dateTime(r.passedAt) },
    { title: '出入口', key: 'gateName' },
    { title: '方向', key: 'directionText', width: 60 },
    { title: '对象', render: who },
    { title: '部门或单位', key: 'departmentName' },
    { title: '方式', key: 'methodText' },
    { title: '车位', key: 'spaceNo', width: 80 },
    { title: '结果', width: 70, render: (r) => <Tag code={r.result} text={r.resultText} /> },
  ]
  return (
    <Modal title="出入口通行记录" icon="History" width="min(1100px, 96vw)" onClose={onClose}>
      <div className="access-dialog">
        <FilterBar
          right={can(permissions, 'data:export') && (
            <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>
              {exporting.busy ? '导出中…' : '导出'}
            </button>
          )}
        >
          <input className="inp" type="date" aria-label="日期" value={q.date} max={today()} onChange={set('date')} />
          <select className="inp" aria-label="时段" value={q.hour || ''} disabled={!q.date} onChange={set('hour')}>
            <option value="">全天</option>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{i} 时</option>)}
          </select>
          <select className="inp" aria-label="出入口" value={q.gateId || ''} onChange={set('gateId')}>
            <option value="">全部出入口</option>
            {gates.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select className="inp" aria-label="对象" value={q.subject || ''} onChange={set('subject')}>
            <option value="">人员和车辆</option>
            <option value="PERSON">人员</option>
            <option value="VISITOR">访客</option>
            <option value="VEHICLE">车辆</option>
          </select>
          <select className="inp" aria-label="方向" value={q.direction || ''} onChange={set('direction')}>
            <option value="">全部方向</option>
            <option value="IN">入园</option>
            <option value="OUT">离园</option>
          </select>
          <select className="inp" aria-label="结果" value={q.result || ''} onChange={set('result')}>
            <option value="">全部结果</option>
            <option value="PASSED,ALARM">已放行</option>
            <option value="PASSED">通过</option>
            <option value="DENIED">拒绝</option>
            <option value="ALARM">告警</option>
          </select>
          <KeywordBox placeholder="姓名、车牌、部门" width={170} value={q.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} onRow={onPick} empty="没有符合条件的记录" />
      </div>
    </Modal>
  )
}

export function RecordModal({ record: r, onClose }) {
  const rows = [
    ['时间', dateTime(r.passedAt)],
    ['出入口', r.gateName],
    ['对象', who(r)],
    ['部门或单位', text(r.departmentName)],
    ['方向', r.directionText],
    ['方式', r.methodText],
    r.subjectType === 'VEHICLE' && ['车位', text(r.spaceNo)],
    r.subjectType === 'VEHICLE' && r.name && ['车主', r.name],
    ['结果', <Tag key="t" code={r.result} text={r.resultText} />],
    r.denyReason && ['原因', r.denyReason],
    r.manualByName && ['补登记人', r.manualByName],
    r.manualReason && ['补登记原因', r.manualReason],
  ].filter(Boolean)
  return (
    <DetailModal title="通行记录" icon="ScanFace" onClose={onClose}>
      <div className="kv access-kv">
        {rows.map(([k, v]) => [<span key={k}>{k}</span>, <b key={k + 'v'}>{v}</b>])}
      </div>
    </DetailModal>
  )
}

