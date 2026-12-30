import { useEffect, useRef, useState } from 'react'
import './energy.css'
import {
  addCarbonFactor, addLoadLimit, carbonFactors, carbonTargets, deleteMeter, listMeters, loadLimits, meterPoints, saveMeter, setCarbonTarget, voidLoadLimit,
} from '../../api/energy'
import { get, newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { dateTime, num, text } from '../../format'
import { Card, Confirm, DataTable, Empty, ErrorBox, Field, FilterBar, KeywordBox, Loading, Modal, useList, useSubmit } from '../../components/base'
import { useLoad } from '../power/useLoad'

export const meta = { page: 'system', tab: 'energy', name: '能源参数', order: 70, need: 'system:manage' }

const today = () => dateTime(new Date()).slice(0, 10)
const kw = (v) => num(v, Number(v) % 1 ? 1 : 0) + ' kW'
const plain = (v) => num(v, 5).replace(/\.?0+$/, '')
const SCOPES = [['PARK', '园区总表'], ['BUILDING', '楼栋'], ['FLOOR', '楼层'], ['CATEGORY', '分项']]
const CATEGORIES = [['HVAC', '空调'], ['LIGHTING', '照明'], ['POWER', '动力'], ['OTHER', '其他']]

export default function EnergyParams() {
  const limits = useLoad(loadLimits)
  const factors = useLoad(carbonFactors)
  const targets = useLoad(carbonTargets)
  const list = useList(listMeters)
  const [open, setOpen] = useState(null)
  const keyFor = useRef(newKeeper()).current
  const close = () => setOpen(null)
  const saved = (reload) => () => {
    close()
    toast('已保存', 'success')
    reload()
  }
  const columns = [
    { title: '电表编号', key: 'meterNo' },
    { title: '名称', key: 'name' },
    { title: '范围', width: 90, render: (r) => r.scopeText },
    { title: '分项', width: 70, render: (r) => text(r.categoryText) },
    { title: '位置', render: (r) => [r.buildingName, r.floorName].filter(Boolean).join(' ') || '—' },
    { title: '上级电表', render: (r) => text(r.parentMeterName) },
    { title: '读数来自', render: (r) => (r.pointId ? text(r.deviceName) : '未接入') },
    { title: '倍率', width: 70, render: (r) => num(r.ratio, r.ratio % 1 ? 2 : 0) },
    { title: '操作', width: 110, render: (r) => (
      <>
        <button className="link-btn" onClick={() => setOpen({ meter: r })}>修改</button>
        <button className="link-btn danger" onClick={() => setOpen({ remove: r })}>删除</button>
      </>
    ) },
  ]
  return (
    <div className="page ep-page">
      <div className="ep-top">
        <History title="负荷上限" load={limits} action="改上限" onAdd={() => setOpen({ limit: true })}
          row={(r) => [r.id, dateTime(r.validFrom).slice(0, 16) + ' 起', kw(r.limitKw), r.voidedAt && `${r.voidedByName || ''} ${dateTime(r.voidedAt).slice(5, 16)} 作废`]}
          off={(r) => r.voidedAt} onVoid={(r) => setOpen({ void: r })} />
        <History title="碳排放因子" load={factors} action="改因子" onAdd={() => setOpen({ factor: true })}
          row={(r) => [r.id, r.validFrom + ' 起', plain(r.factor) + ' kg/kWh', r.source]} />
        <History title="每月碳排放目标" load={targets} action="设目标" onAdd={() => setOpen({ target: true })}
          row={(r) => [r.id, r.period, num(r.targetT, 1) + ' t']} />
      </div>
      <Card title="电表" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar right={<button className="btn pri" onClick={() => setOpen({ meter: {} })}>新增电表</button>}>
          <KeywordBox placeholder="编号、名称" value={list.query.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
          <select className="inp" aria-label="范围" value={list.query.scope || ''} onChange={(e) => list.setFilter({ scope: e.target.value })}>
            <option value="">全部范围</option>
            {SCOPES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
          </select>
        </FilterBar>
        <DataTable list={list} columns={columns} empty={list.query.keyword || list.query.scope ? '没有找到' : '还没有电表'} />
      </Card>
      {open?.limit && <Edit title="改负荷上限" save={addLoadLimit} onClose={close} onSaved={saved(limits.reload)} hint="1 到 99,999 kW。已经在报的超限不受影响。"
        fields={[['limitKw', '上限（kW）', { type: 'number', step: 'any' }], ['validFrom', '什么时候开始用（不填就是现在）', { type: 'datetime-local', optional: true }]]} />}
      {open?.factor && <Edit title="改碳排放因子" save={addCarbonFactor} onClose={close} onSaved={saved(factors.reload)} hint="生效前的碳排放不重算。"
        fields={[['factor', '因子（kg/kWh）', { type: 'number', step: 'any' }], ['validFrom', '生效日期', { type: 'date', min: today() }], ['source', '来源', { maxLength: 120 }]]} />}
      {open?.target && <Edit title="设每月碳排放目标" save={setCarbonTarget} onClose={close} onSaved={saved(targets.reload)}
        fields={[['period', '月份', { type: 'month' }], ['targetT', '目标（t）', { type: 'number', step: 'any' }]]} />}
      {open?.meter && <EditMeter row={open.meter} onClose={close} onSaved={saved(list.reload)} />}
      {open?.void && (
        <Confirm title={`作废负荷上限 ${kw(open.void.limitKw)}`} okText="作废" danger onClose={close}
          onOk={async () => {
            await voidLoadLimit(open.void.id, keyFor(open.void.id))
            close()
            toast('已作废', 'success')
            limits.reload()
          }}>
          作废后用它前面的一条。以前报过的超限记录不变。
        </Confirm>
      )}
      {open?.remove && (
        <Confirm title={`删除“${open.remove.name}”`} okText="删除" danger onClose={close}
          onOk={async () => {
            await deleteMeter(open.remove.id)
            close()
            toast('已删除', 'success')
            list.reload()
          }}>
          以前的用电记录还在，以后不再统计。
        </Confirm>
      )}
    </div>
  )
}

/** 从新到旧的一列值 */
function History({ title, load: { data, error, reload }, action, onAdd, row, off, onVoid }) {
  return (
    <Card title={title} right={<button className="btn" onClick={onAdd}>{action}</button>} bodyStyle={{ overflow: 'auto' }}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : (
        <Loading on={!data} style={{ minHeight: 60 }}>
          {data?.length === 0 && <Empty text="还没设" />}
          {data?.map((r) => {
            const [id, when, value, note] = row(r)
            return (
              <div key={id} className={'ep-row' + (off?.(r) ? ' off' : '')}>
                <span>{when}{note && <em>{note}</em>}</span><b className="num">{value}</b>
                {onVoid && !off(r) && <button className="link-btn danger" onClick={() => onVoid(r)}>作废</button>}
              </div>
            )
          })}
        </Loading>
      )}
    </Card>
  )
}

const Foot = ({ busy, onClose }) => (
  <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
    <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
    <button className="btn pri" disabled={busy}>{busy ? '保存中…' : '保存'}</button>
  </div>
)

function Edit({ title, fields: inputs, save, hint, onClose, onSaved }) {
  const [form, setForm] = useState(Object.fromEntries(inputs.map(([k]) => [k, ''])))
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = Object.fromEntries(inputs.map(([k, , { type }]) => {
      const v = form[k]
      return [k, v === '' ? null : type === 'number' ? Number(v) : type === 'datetime-local' ? v + ':00+08:00' : v]
    }))
    await save(body, keyFor(body))
    onSaved()
  })
  return (
    <Modal title={title} icon="Leaf" width={420} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit} noValidate>
        {inputs.map(([k, label, { optional, ...props }], i) => (
          <Field key={k} label={label} required={!optional} error={fields[k]}>
            <input className="inp" name={k} autoFocus={i === 0} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...props} />
          </Field>
        ))}
        {hint && <p className="muted ep-hint">{hint}</p>}
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <Foot busy={busy} onClose={onClose} />
      </form>
    </Modal>
  )
}

function EditMeter({ row, onClose, onSaved }) {
  const [form, setForm] = useState({
    meterNo: row.meterNo || '', name: row.name || '', scope: row.scope || 'FLOOR', category: row.category || '', pointId: row.pointId || '',
    parentMeterId: row.parentMeterId || '', buildingId: row.buildingId || '', floorId: row.floorId || '', ratio: row.ratio ?? 1,
  })
  const [search, setSearch] = useState('')
  const keyFor = useRef(newKeeper()).current
  const options = useLoad(() => Promise.all([get('/buildings'), ...['PARK', 'BUILDING', 'FLOOR'].map((scope) => listMeters({ scope, pageSize: 100 }))])
    .then(([buildings, ...pages]) => ({ buildings, parents: pages.flatMap((p) => p.items).filter((m) => m.id !== row.id) })))
  const points = useLoad(() => meterPoints({ keyword: search, meterId: row.id }), [search])
  const floors = useLoad(() => (form.buildingId ? get('/buildings/' + form.buildingId).then((b) => b.floors) : Promise.resolve([])), [form.buildingId])
  const { busy, fields, error, submit } = useSubmit(async () => {
    const orNull = (v) => (v === '' ? null : v)
    const body = { ...form, ratio: form.ratio === '' ? null : Number(form.ratio) }
    for (const k of ['category', 'pointId', 'parentMeterId', 'buildingId', 'floorId']) body[k] = orNull(form[k])
    await saveMeter(row.id, body, keyFor(body))
    onSaved()
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value, ...(k === 'buildingId' && { floorId: '' }) })
  // 现在选着的测点不在搜索结果里也要能看到
  const shown = points.data || []
  const loadError = options.error || points.error || floors.error
  const pick = (k, label, items, empty, required) => (
    <Field label={label} required={required} error={fields[k]}>
      <select className="inp" name={k} value={form[k]} onChange={edit(k)}>
        {empty && <option value="">{empty}</option>}
        {items.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    </Field>
  )
  const park = form.scope === 'PARK'
  return (
    <Modal title={row.id ? '修改电表' : '新增电表'} icon="Zap" width={600} onClose={busy ? undefined : onClose}>
      {loadError ? (
        <ErrorBox error={loadError} onRetry={() => { options.reload(); points.reload(); floors.reload() }} />
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="ep-form">
            <Field label="电表编号" required error={fields.meterNo}>
              <input className="inp" name="meterNo" autoFocus maxLength={40} value={form.meterNo} onChange={edit('meterNo')} />
            </Field>
            <Field label="名称" required error={fields.name}>
              <input className="inp" name="name" maxLength={80} value={form.name} onChange={edit('name')} />
            </Field>
            {pick('scope', '范围', SCOPES, null, true)}
            {form.scope === 'CATEGORY' && pick('category', '分项', CATEGORIES, '请选择', true)}
            {!park && pick('buildingId', '楼栋', (options.data?.buildings || []).map((b) => [b.id, b.name]), '不限', form.scope !== 'CATEGORY')}
            {['FLOOR', 'CATEGORY'].includes(form.scope) && pick('floorId', '楼层', (floors.data || []).map((f) => [f.id, f.name]), '不限', form.scope === 'FLOOR')}
            {pick('parentMeterId', '上级电表', (options.data?.parents || []).map((m) => [m.id, m.name]), '没有上级')}
            <Field label="倍率" required error={fields.ratio}>
              <input className="inp" name="ratio" type="number" step="any" value={form.ratio} onChange={edit('ratio')} />
            </Field>
          </div>
          <Field label="找测点（设备名称、编号）">
            <PointSearch onSearch={setSearch} />
          </Field>
          {pick('pointId', '累计电量测点', [
            ...(row.pointId && !shown.some((p) => p.pointId === row.pointId) ? [[row.pointId, text(row.deviceName) + ' 现在用的']] : []),
            ...shown.map((p) => [p.pointId, `${p.deviceName} ${p.assetNo} ${p.name}`]),
          ], '请选择', true)}
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <Foot busy={busy || !options.data} onClose={onClose} />
        </form>
      )}
    </Modal>
  )
}

function PointSearch({ onSearch }) {
  const [v, setV] = useState('')
  useEffect(() => {
    const t = setTimeout(() => onSearch(v.trim()), 300)
    return () => clearTimeout(t)
  }, [v, onSearch])
  return <input className="inp" name="pointSearch" value={v} onChange={(e) => setV(e.target.value)} />
}
