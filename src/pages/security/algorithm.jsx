// 改一个识别算法：开关、报警阈值、用在哪些摄像机上
import { useMemo, useState } from 'react'
import { listCameras, updateAlgorithm } from '../../api/security'
import { toast } from '../../bus'
import { Empty, Field, Modal, SearchBox, Switch, useSubmit } from '../../components/base'
import { Loaded, useData } from '../access/shared'

async function everyCamera(signal) {
  const all = []
  for (let page = 1; ; page++) {
    const d = await listCameras({ page, pageSize: 100, sort: 'name' }, signal)
    all.push(...d.items)
    if (!d.items.length || all.length >= d.total) return all
  }
}

export function AlgorithmModal({ algorithm: a, onSaved, onClose }) {
  const cameras = useData(everyCamera, [])
  const [on, setOn] = useState(a.enabled)
  const [threshold, setThreshold] = useState(String(a.thresholdPct))
  const [picked, setPicked] = useState(() => new Set(a.cameraIds))
  const [word, setWord] = useState('')
  const shown = useMemo(() => {
    const w = word.trim().toLowerCase()
    return cameras.data?.filter((c) => !w || [c.name, c.location, c.assetNo].join(' ').toLowerCase().includes(w)) || []
  }, [cameras.data, word])
  const saving = useSubmit(async () => {
    await updateAlgorithm(a.id, { enabled: on, thresholdPct: threshold === '' ? null : Number(threshold), cameraIds: [...picked] })
    toast('已保存', 'success')
    onSaved()
  })
  const mark = (ids, yes) => setPicked((s) => {
    const next = new Set(s)
    ids.forEach((id) => (yes ? next.add(id) : next.delete(id)))
    return next
  })
  const all = shown.length > 0 && shown.every((c) => picked.has(c.id))
  return (
    <Modal title={a.name} icon="ScanEye" width={620} onClose={onClose}
      foot={
        <>
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn pri" disabled={saving.busy || !cameras.data} onClick={saving.submit}>{saving.busy ? '保存中…' : '保存'}</button>
        </>
      }>
      <div className="sec-form">
        <Field label="启用"><Switch on={on} onChange={setOn} /></Field>
        <Field label="报警阈值（%）" required error={saving.fields.thresholdPct}>
          <input className="inp" type="number" min="1" max="100" step="0.5" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
        </Field>
      </div>
      <div className="row sec-pick">
        <b>摄像机</b><span className="muted">已选 {picked.size} 台</span>
        <SearchBox value={word} onChange={setWord} placeholder="名称、位置、编号" />
      </div>
      <Loaded from={cameras}>
        {() => (
          <div className="sec-cameras">
            {shown.length > 0 && (
              <label><input type="checkbox" checked={all} onChange={() => mark(shown.map((c) => c.id), !all)} /><b>全选{word.trim() && '搜到的'}</b></label>
            )}
            {shown.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => mark([c.id], e.target.checked)} />
                <span>{c.name}</span><span className="muted">{c.location}</span>
              </label>
            ))}
            {!shown.length && <Empty text="没有找到摄像机" />}
          </div>
        )}
      </Loaded>
      {(saving.error || saving.fields.cameraIds) && <p className="sec-error" role="alert">{saving.error?.message || saving.fields.cameraIds}</p>}
    </Modal>
  )
}
