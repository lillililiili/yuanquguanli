import { useState } from 'react'
import { Field, Modal, useSubmit } from '../../components/base'
import { importDevices, importTemplate } from '../../api/asset'
import { toast } from '../../bus'

/** 选好文件先检查，没有错才能导入 */
export default function ImportDevices({ onClose, onSaved }) {
  const [file, setFile] = useState(null)
  const [result, setResult] = useState(null)
  const check = useSubmit(async () => setResult(await importDevices(file, true)))
  const save = useSubmit(async () => {
    const r = await importDevices(file, false)
    if (r.errors.length) setResult(r)
    else onSaved(r.okCount)
  })
  const template = async () => {
    try {
      await importTemplate()
    } catch (e) {
      toast(e.message, 'alarm')
    }
  }
  const busy = check.busy || save.busy
  const wrong = [check, save].map((s) => s.fields.file || s.error?.message).find(Boolean)
  const bad = result?.errors.length > 0
  return (
    <Modal title="导入设备" icon="Upload" width={620} onClose={busy ? undefined : onClose}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={onClose}>取消</button>
          {result && !bad
            ? <button className="btn pri" disabled={busy} onClick={save.submit}>{save.busy ? '导入中…' : `导入 ${result.okCount} 台`}</button>
            : <button className="btn pri" disabled={busy || !file} onClick={check.submit}>{check.busy ? '检查中…' : '检查'}</button>}
        </>
      }>
      <p style={{ marginTop: 0 }}>先<button className="link-btn" onClick={template}>下载模板</button>，填好再选文件。一次最多 5000 台，只新增，不改已有的。</p>
      <Field label="文件" error={wrong}>
        <input type="file" accept=".xlsx" disabled={busy}
          onChange={(e) => {
            setFile(e.target.files[0] || null)
            setResult(null)
          }} />
      </Field>
      {result && !bad && <div className="dv-good">{result.totalCount} 台都没问题</div>}
      {bad && (
        <>
          <div className="form-error" role="alert">共 {result.totalCount} 台，{result.totalCount - result.okCount} 台有错。改好文件再选一次。</div>
          <div className="dv-errors">
            <table className="tbl dense">
              <thead><tr><th>行</th><th>列</th><th>问题</th></tr></thead>
              <tbody>{result.errors.map((e, i) => <tr key={i}><td>{e.row}</td><td>{e.field}</td><td>{e.message}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
