import { useState } from 'react'
import { Empty, ErrorBox, Loading, Modal, useSubmit } from '../../components/base'
import { devicePoints, saveDevicePoints } from '../../api/asset'
import { listGateways } from '../../api/iot'
import { useLoad } from '../power/useLoad'
import { Buttons } from './parts'

const COLUMNS = [
  ['name', '名称', 120], ['code', '代码', 130], ['unit', '单位', 70], ['gatewayId', '网关', 150], ['sourceAddress', '网关里的地址', 180],
  ['scale', '倍率', 70], ['sampleSeconds', '间隔（秒）', 80], ['normalMin', '正常下限', 80], ['normalMax', '正常上限', 80],
]
const NUMBERS = ['scale', 'sampleSeconds', 'normalMin', 'normalMax']
const NEW = { name: '', code: '', unit: '', gatewayId: '', sourceAddress: '', scale: '1', sampleSeconds: '60', normalMin: '', normalMax: '' }

/** 测点：从哪个网关的哪个地址取数，乘多少，正常范围是多少 */
export default function EditPoints({ device, onClose, onSaved }) {
  const { data, error, reload } = useLoad(() => Promise.all([devicePoints(device.id), listGateways()]).then(([points, gateways]) => ({ points, gateways })))
  return (
    <Modal title={device.name + '的测点'} icon="SlidersHorizontal" width="min(1160px, 96vw)" onClose={onClose}>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {!data && !error && <Loading on style={{ minHeight: 160 }} />}
      {data && <Form device={device} data={data} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  )
}

function Form({ device, data, onClose, onSaved }) {
  const [rows, setRows] = useState(() => data.points.map((p) => ({ ...p, key: p.id, ...Object.fromEntries(COLUMNS.map(([k]) => [k, p[k] == null ? '' : String(p[k])])) })))
  const { busy, fields, error, submit } = useSubmit(async () => {
    const points = rows.map((r) => ({
      id: r.id, ...Object.fromEntries(COLUMNS.map(([k]) => [k, r[k].trim() === '' ? null : NUMBERS.includes(k) ? Number(r[k]) : r[k].trim()])),
    }))
    await saveDevicePoints(device.id, points)
    onSaved()
  })
  const set = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  return (
    <form onSubmit={submit}>
      <div className="dv-points">
        <table className="tbl dense">
          <thead><tr>{COLUMNS.map(([k, name, width]) => <th key={k} style={{ minWidth: width }}>{name}</th>)}<th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key}>
                {COLUMNS.map(([k, name]) => {
                  const wrong = fields[`points[${i}].${k}`]
                  const common = { className: 'inp', 'aria-label': `第 ${i + 1} 行${name}`, value: r[k], onChange: (e) => set(i, k, e.target.value) }
                  return (
                    <td key={k}>
                      {k === 'gatewayId' ? (
                        <select {...common}>
                          <option value="">不接入</option>
                          {data.gateways.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                      ) : <input {...common} type={NUMBERS.includes(k) ? 'number' : 'text'} step="any" />}
                      {wrong && <em className="form-error" role="alert">{wrong}</em>}
                    </td>
                  )
                })}
                <td><button type="button" className="link-btn danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>删除</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty text="还没有配测点" />}
      </div>
      <button type="button" className="btn sm" style={{ marginTop: 10 }} disabled={rows.length >= 200}
        onClick={() => setRows([...rows, { ...NEW, key: Math.random() }])}>加一个测点</button>
      {error && <div className="form-error" role="alert">{error.message}</div>}
      <Buttons busy={busy} text="保存" onClose={onClose} />
    </form>
  )
}
