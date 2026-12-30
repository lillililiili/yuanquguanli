// P13 设备台账
import { useEffect, useState } from 'react'
import { deviceCategories, deviceStats, deviceStatsByCategory, exportDevices, keyDevices, listBuildings, listDevices } from '../../api/asset'
import { listSubsystems } from '../../api/iot'
import { go, toast } from '../../bus'
import { dateTime, num, text } from '../../format'
import Icon from '../../components/Icon'
import { Card, DataTable, DetailModal, ErrorBox, FilterBar, KeywordBox, Loading, StatusTag, useList, usePolling, useSubmit } from '../../components/base'
import { can, useSession } from '../../session'
import { useLoad } from '../power/useLoad'
import DeviceDetail from './DeviceDetail'
import EditDevice from './EditDevice'
import ImportDevices from './ImportDevices'
import KeyDevices from './KeyDevices'
import { place } from './reading'
import './devices.css'

export const meta = { page: 'ops', tab: 'devices', name: '设备台账', order: 40, need: 'ops:view' }

const STATUS = [['ONLINE', '在线'], ['OFFLINE', '离线'], ['ALARM', '告警'], ['REPAIRING', '维修中'], ['UNKNOWN', '未知']]

export default function Devices({ params }) {
  const list = useList(listDevices, { pageSize: '10' })
  const { page, pageSize, ...filter } = list.query
  const { permissions } = useSession()
  const manage = can(permissions, 'system:manage')
  const [top, setTop] = useState({ stats: null, keys: null, error: null })
  const [dialog, setDialog] = useState(null)
  const options = useLoad(() => Promise.all([deviceCategories(), listBuildings()]).then(([categories, buildings]) => ({ categories, buildings })))
  const id = params[0]

  const loadTop = () => Promise.all([deviceStats(), keyDevices()]).then(
    ([stats, keys]) => setTop({ stats, keys, error: null }), (error) => setTop({ stats: null, keys: null, error }))
  usePolling(loadTop, 60_000)
  const refresh = () => {
    list.reload()
    loadTop()
  }
  const exporting = useSubmit(() => exportDevices(filter))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])
  const show = (next) => go(`#/ops/devices${next ? '/' + next : ''}?${location.hash.split('?')[1] || ''}`)
  const saved = (words) => {
    setDialog(null)
    toast(words, 'success')
    refresh()
  }

  const s = top.stats
  const cards = [
    ['设备总数', s?.total, 'Server', '#22a596,#00796e', s?.onlineRatePct != null && `在线率 ${num(s.onlineRatePct, 1)}%`, null],
    ['离线', s?.offline, 'WifiOff', '#9fb0ae,#6b7f7c', s?.unknown > 0 && `另有 ${num(s.unknown)} 台未知`, { displayStatus: 'OFFLINE' }],
    ['告警', s?.alarm, 'BellRing', '#f27b7f,#dc3f45', null, { displayStatus: 'ALARM' }],
    ['维修中', s?.repairing, 'Wrench', '#f8bb52,#ee9412', null, { displayStatus: 'REPAIRING' }],
    ['重点设备', s?.keyCount, 'Star', '#6fa8fb,#3d78e8', s?.keyAbnormal > 0 && `${num(s.keyAbnormal)} 台读数偏离`, { isKey: 'true' }],
  ]
  const columns = [
    { title: '资产编号', render: (d) => <>{d.assetNo}{d.pointCode && <small className="dv-sub">点位 {d.pointCode}</small>}</> },
    { title: '名称', render: (d) => <b>{d.name}</b> },
    { title: '类型', key: 'categoryText' },
    { title: '型号', key: 'model' },
    { title: '位置', render: place },
    { title: '状态', width: 80, render: (d) => <StatusTag code={d.displayStatus} text={d.displayStatusText} /> },
    { title: '投运', width: 90, render: (d) => <span className="num">{text(d.commissionedOn?.slice(0, 7))}</span> },
    { title: '最近维保', width: 110, render: (d) => <span className="num">{dateTime(d.lastMaintainedAt).slice(0, 10)}</span> },
    { title: '健康度', width: 70, render: (d) => num(d.healthScore) },
  ]
  const select = (k, label, items) => (
    <select className="inp" aria-label={label} value={list.query[k] || ''} onChange={(e) => list.setFilter({ [k]: e.target.value })}>
      <option value="">全部{label}</option>
      {items.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
    </select>
  )
  const filtered = Object.values(filter).some((v) => v)
  return (
    <div className="page dv-page">
      <div className="dv-kpis">
        {cards.map(([label, value, icon, colors, sub, filterTo]) => (
          <button key={label} className="card kpi" onClick={() => (filterTo ? list.setFilter({ displayStatus: '', isKey: '', ...filterTo }) : setDialog('make'))}>
            <span className="ic" style={{ background: `linear-gradient(135deg,${colors})` }}><Icon name={icon} size={26} /></span>
            <span><span className="lb">{label}</span><span className="v num">{num(value)}<small>台</small></span>{sub && <span className="s">{sub}</span>}</span>
          </button>
        ))}
      </div>
      <KeyDevices items={top.keys} error={top.error} onRetry={loadTop} />
      <Card title="设备台账" bodyStyle={{ display: 'flex', flexDirection: 'column' }}
        right={<button className="btn" onClick={() => setDialog('systems')}><Icon name="Network" size={15} />接入信息</button>}>
        <FilterBar
          right={
            <>
              {can(permissions, 'data:export') && (
                <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>{exporting.busy ? '导出中…' : '导出'}</button>
              )}
              {manage && <button className="btn" onClick={() => setDialog('import')}>导入</button>}
              {manage && <button className="btn pri" onClick={() => setDialog('add')}>新增设备</button>}
            </>
          }>
          {select('category', '类型', (options.data?.categories || []).map((c) => [c.category, c.categoryText]))}
          {select('buildingId', '位置', (options.data?.buildings || []).map((b) => [b.id, b.name]))}
          {select('displayStatus', '状态', STATUS)}
          <label className="row"><input type="checkbox" checked={list.query.isKey === 'true'} onChange={(e) => list.setFilter({ isKey: e.target.checked ? 'true' : '' })} />只看重点</label>
          <KeywordBox placeholder="编号 / 名称 / 型号" value={list.query.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} onRow={(d) => show(d.id)} empty={filtered ? '没有找到' : '还没有设备'} />
      </Card>
      {id && (
        <DeviceDetail key={id} id={id} onClose={() => show(null)} onChanged={() => saved('已保存')}
          onDeleted={() => {
            show(null)
            saved('已停用')
          }} />
      )}
      {dialog === 'add' && <EditDevice onClose={() => setDialog(null)} onSaved={() => saved('已保存')} />}
      {dialog === 'import' && <ImportDevices onClose={() => setDialog(null)} onSaved={(n) => saved(`已导入 ${n} 台`)} />}
      {dialog === 'make' && (
        <Make onClose={() => setDialog(null)} onPick={(next) => {
          setDialog(null)
          list.setFilter({ displayStatus: '', isKey: '', buildingId: '', keyword: '', ...next })
        }} />
      )}
      {dialog === 'systems' && <Systems onClose={() => setDialog(null)} />}
    </div>
  )
}

const PARTS = [
  ['总数', 'total', {}], ['离线', 'offline', { displayStatus: 'OFFLINE' }], ['告警', 'alarm', { displayStatus: 'ALARM' }],
  ['维修中', 'repairing', { displayStatus: 'REPAIRING' }], ['未知', 'unknown', { displayStatus: 'UNKNOWN' }], ['重点', 'keyCount', { isKey: 'true' }],
]

/** 设备总数由哪些设备组成，点数字看是哪几台 */
function Make({ onClose, onPick }) {
  const { data, error, reload } = useLoad(deviceStatsByCategory)
  const cell = (n, next) => (n ? <button className="link-btn num" onClick={() => onPick(next)}>{num(n)}</button> : <span className="muted num">0</span>)
  return (
    <DetailModal title="设备总数" icon="Server" onClose={onClose}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ minHeight: 160 }}>
          <table className="tbl dense">
            <thead><tr><th>类型</th>{PARTS.map(([name]) => <th key={name}>{name}</th>)}</tr></thead>
            <tbody>
              {data?.map((r) => (
                <tr key={r.category}>
                  <td><b>{r.categoryText}</b></td>
                  {PARTS.map(([name, k, next]) => <td key={name}>{cell(r[k], { category: r.category, ...next })}</td>)}
                </tr>
              ))}
              {data && <tr><td><b>合计</b></td>{PARTS.map(([name, k, next]) => <td key={name}>{cell(data.reduce((n, r) => n + r[k], 0), { category: '', ...next })}</td>)}</tr>}
            </tbody>
          </table>
        </Loading>
      )}
    </DetailModal>
  )
}

/** 各子系统接入得怎么样 */
function Systems({ onClose }) {
  const { data, error, reload } = useLoad(listSubsystems)
  return (
    <DetailModal title="接入信息" icon="Network" onClose={onClose}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ minHeight: 160 }}>
          <table className="tbl">
            <thead><tr><th>子系统</th><th>厂家</th><th>网关</th><th>最近通信</th><th>设备</th><th>在线率</th></tr></thead>
            <tbody>
              {data?.map((x) => (
                <tr key={x.code}>
                  <td><b>{x.name}</b></td>
                  <td>{text(x.vendor)}</td>
                  <td>{x.gatewayOnline == null ? <span className="tag gray">未接入</span> : <span className={'tag ' + (x.gatewayOnline ? 'green' : 'red')}>{x.gatewayOnline ? '在线' : '离线'}</span>}</td>
                  <td className="num">{dateTime(x.lastSeenAt)}</td>
                  <td className="num">{num(x.deviceCount)}</td>
                  <td className="num">{x.onlineRatePct == null ? '—' : num(x.onlineRatePct, 1) + '%'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Loading>
      )}
    </DetailModal>
  )
}
