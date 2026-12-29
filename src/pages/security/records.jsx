// 识别记录：查询、导出、看单条、复核
import { useEffect, useRef, useState } from 'react'
import { exportRecognitions, getCamera, listAlgorithms, listRecognitions, reviewRecognition } from '../../api/security'
import { go, toast } from '../../bus'
import { DataTable, FilterBar, KeywordBox, Modal, useList, useSubmit } from '../../components/base'
import { dateTime, num, text } from '../../format'
import { can, useSession } from '../../session'
import { range, today, useData } from '../access/shared'

const RESULTS = [
  ['PERSON', '人员'], ['VEHICLE', '车辆'], ['ABNORMAL', '异常事件'], ['INTRUSION', '周界入侵'], ['CLIMBING', '攀爬翻越'], ['OFF_DUTY', '人员离岗'],
  ['SLEEPING', '人员睡岗'], ['CROWD', '人员聚集'], ['TAILGATING', '尾随进入'], ['NO_HELMET', '未戴安全帽'], ['NO_MASK', '未戴口罩'], ['SMOKE', '发现烟雾'],
  ['FLAME', '发现明火'], ['FIRE_LANE_BLOCKED', '消防通道被占'], ['EBIKE_IN_ELEVATOR', '电动车进电梯'],
]
const toParams = ({ date, ...q }) => ({ ...q, ...range(date) })
export const percent = (v) => (v == null ? '—' : num(v, 1) + '%')
export const Result = ({ r }) => (r.abnormal ? <span className="tag orange">{r.resultCodeText}</span> : r.resultCodeText)

export function RecordsModal({ turn, onPick, onClose }) {
  const { permissions } = useSession()
  const algorithms = useData(listAlgorithms, [])
  const list = useList((q, signal) => listRecognitions(toParams(q), signal))
  const q = list.query
  const camera = useData((signal) => (q.cameraId ? getCamera(q.cameraId, signal) : Promise.resolve(null)), [q.cameraId])
  const exporting = useSubmit(() => exportRecognitions(toParams({ ...q, page: '', pageSize: '' })))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  useEffect(() => {
    if (turn) list.reload()
  }, [turn])
  const set = (k) => (e) => list.setFilter({ [k]: e.target.value })
  const columns = [
    { title: '时间', width: 170, render: (r) => dateTime(r.capturedAt) },
    { title: '摄像机', key: 'cameraName' },
    { title: '位置', key: 'location' },
    { title: '识别结果', render: (r) => <Result r={r} /> },
    { title: '置信度', width: 80, render: (r) => percent(r.confidencePct) },
    { title: '事件', key: 'eventNo' },
    { title: '复核', key: 'reviewResultText', width: 90 },
  ]
  return (
    <Modal title="识别记录" icon="ScanEye" width="min(1100px, 96vw)" onClose={onClose}>
      <div className="sec-dialog">
        <FilterBar right={can(permissions, 'data:export') && (
          <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>{exporting.busy ? '导出中…' : '导出'}</button>
        )}>
          <input className="inp" type="date" aria-label="日期" value={q.date || ''} max={today()} onChange={set('date')} />
          <select className="inp" aria-label="算法" value={q.algorithmId || ''} onChange={set('algorithmId')}>
            <option value="">全部算法</option>
            {algorithms.data?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select className="inp" aria-label="识别结果" value={q.resultCode || ''} onChange={set('resultCode')}>
            <option value="">全部结果</option>
            {RESULTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {q.cameraId && (
            <button className="btn" title="看全部摄像机" onClick={() => list.setFilter({ cameraId: '' })}>{camera.data?.name || '一台摄像机'} ×</button>
          )}
          <KeywordBox placeholder="摄像机、位置、事件编号" width={200} value={q.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} onRow={onPick} empty="没有符合条件的记录" />
      </div>
    </Modal>
  )
}

export function RecordModal({ record, onChanged, onClose }) {
  const { permissions } = useSession()
  const [r, setR] = useState(record)
  const result = useRef(null)
  const saving = useSubmit(async () => {
    setR(await reviewRecognition(r.id, result.current))
    toast('已复核', 'success')
    onChanged()
  })
  const [left, top, width, height] = (r.box || []).map((x) => x * 100 + '%')
  return (
    <Modal title="识别记录" icon="ScanEye" width={r.snapshotUrl ? 760 : 520} onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={() => go('#/security/camera/' + r.cameraId)}>查看摄像机</button>
          {r.eventId && can(permissions, 'event:view') && <button className="btn pri" onClick={() => go('#/events/pending/' + r.eventId)}>查看事件</button>}
          <button className="btn" onClick={onClose}>关闭</button>
        </>
      }>
      {r.snapshotUrl && (
        <div className="sec-photo">
          <img src={r.snapshotUrl} alt={r.cameraName + '的抓拍'} />
          {r.box && <i style={{ left, top, width, height }} />}
        </div>
      )}
      <div className="kv sec-kv">
        <span>时间</span><b>{dateTime(r.capturedAt)}</b>
        <span>摄像机</span><b>{r.cameraName}</b>
        <span>位置</span><b>{text(r.location)}</b>
        <span>算法</span><b>{r.algorithmName}</b>
        <span>识别结果</span><b><Result r={r} /></b>
        <span>置信度</span><b>{percent(r.confidencePct)}</b>
        {r.eventNo && <><span>事件</span><b>{r.eventNo}</b></>}
        <span>复核</span>
        <div className="row">
          {[['CORRECT', '识别正确'], ['WRONG', '识别错误']].map(([k, t]) => (
            <button key={k} className={'btn sm' + (r.reviewResult === k ? ' pri' : '')} aria-pressed={r.reviewResult === k}
              disabled={saving.busy || r.reviewResult === k} onClick={() => {
                result.current = k
                saving.submit()
              }}>{t}</button>
          ))}
        </div>
      </div>
      {saving.error && <p className="sec-error" role="alert">{saving.error.message}</p>}
    </Modal>
  )
}
