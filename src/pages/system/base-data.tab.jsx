// 基础资料：楼栋、人员、车位这些清单，用一个 Excel 成批录。
import { useEffect, useState } from 'react'
import { exportBaseData, importBaseData, listBaseData } from '../../api/system'
import { toast } from '../../bus'
import { num } from '../../format'
import { Card, ErrorBox, Field, Modal, useSubmit } from '../../components/base'
import { num } from '../../format'
import './base-data.css'

export const meta = { page: 'system', tab: 'base-data', name: '基础资料', order: 65, need: 'system:manage' }

const SPACES = ['楼栋', '楼层', '房间']

export default function BaseData() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [uploading, setUploading] = useState(false)
  const load = () => {
    setError(null)
    listBaseData().then(setRows, setError)
  }
  useEffect(load, [])
  const down = useSubmit(exportBaseData)
  useEffect(() => {
    if (down.error) toast(down.error.message, 'alarm')
  }, [down.error])

  const group = (list) => (
    <div className="bd-tiles">
      {list.map((r) => <div key={r.name} className="bd-tile"><span>{r.name}</span><b className="num">{num(r.count)}</b></div>)}
    </div>
  )
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="基础资料" bodyStyle={{ overflow: 'auto' }} right={
        <>
          <button className="btn" disabled={down.busy} onClick={down.submit}>{down.busy ? '下载中…' : '下载 Excel'}</button>
          <button className="btn pri" onClick={() => setUploading(true)}>上传</button>
        </>
      }>
        {error ? <ErrorBox error={error} onRetry={load} /> : !rows ? <div className="muted">加载中…</div> : (
          <ol className="bd-steps">
            <li><h4>先导这三张表</h4>{group(rows.filter((r) => SPACES.includes(r.name)))}</li>
            <li><h4>再到<a href="#/ops/devices">设备台账</a>导入设备，到<a href="#/ops/gateways">接入网关</a>加网关，到<a href="#/system/departments">部门</a>加部门</h4></li>
            <li><h4>最后导其余的表</h4>{group(rows.filter((r) => !SPACES.includes(r.name)))}</li>
          </ol>
        )}
      </Card>
      {uploading && (
        <Upload onClose={() => setUploading(false)}
          onSaved={() => {
            setUploading(false)
            toast('已导入', 'success')
            load()
          }} />
      )}
    </div>
  )
}

const changes = (r) => r.sheets.reduce((n, s) => n + s.added + s.changed + s.stopped, 0)

/** 先检查，没有错才能导入 */
function Upload({ onClose, onSaved }) {
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null)
  const check = useSubmit(async () => setResult(await importBaseData(file, true)))
  const save = useSubmit(async () => {
    const r = await importBaseData(file, false)
    if (r.errorCount) setResult(r)
    else onSaved()
  })
  const busy = check.busy || save.busy
  const wrong = [check, save].map((s) => s.fields.file || s.error?.message).find(Boolean)
  const bad = result?.errorCount > 0
  const total = result && !bad ? changes(result) : 0
  return (
    <Modal title="上传基础资料" icon="Upload" width={680} onClose={busy ? undefined : onClose}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={onClose}>取消</button>
          {total > 0
            ? <button className="btn pri" disabled={busy} onClick={save.submit}>{save.busy ? '导入中…' : `导入 ${num(total)} 条`}</button>
            : <button className="btn pri" disabled={busy || !file || !!result} onClick={check.submit}>{check.busy ? '检查中…' : '检查'}</button>}
        </>
      }>
      <Field label="文件" error={wrong}>
        <input type="file" accept=".xlsx" disabled={busy}
          onChange={(e) => {
            setFile(e.target.files[0] || null)
            setResult(null)
          }} />
      </Field>
      {bad && (
        <>
          <div className="form-error" role="alert">有 {num(result.errorCount)} 处错，都没有导入。改好文件再选一次。</div>
          <div className="bd-table">
            <table className="tbl dense">
              <thead><tr><th>表</th><th>行</th><th>列</th><th>问题</th></tr></thead>
              <tbody>
                {result.errors.map((e, i) => <tr key={i}><td>{e.sheet}</td><td>{e.row}</td><td>{e.field}</td><td>{e.message}</td></tr>)}
              </tbody>
            </table>
          </div>
          {result.errorCount > result.errors.length && <p className="muted">只列出前 {result.errors.length} 处</p>}
        </>
      )}
      {result && !bad && (total === 0 ? <div className="bd-good">和现有的一样，不用导入</div> : (
        <div className="bd-table">
          <table className="tbl dense">
            <thead><tr><th>表</th><th>新增</th><th>修改</th><th>停用</th><th>没变</th></tr></thead>
            <tbody>
              {result.sheets.map((s) => (
                <tr key={s.name}><td>{s.name}</td><td>{num(s.added)}</td><td>{num(s.changed)}</td><td>{num(s.stopped)}</td><td>{num(s.unchanged)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </Modal>
  )
}
