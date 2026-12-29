// 告警规则：读数超过多少、持续多久，就生成哪种事件
import { useEffect, useRef, useState } from 'react'
import { deleteRule, listRules, rulePoints, saveRule } from '../../api/event'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { num } from '../../format'
import { Card, Confirm, DataTable, Field, FilterBar, Modal, StatusTag, Switch, useList, useSubmit } from '../../components/base'
import { Pick } from '../events/PlacePicker'
import { CATEGORIES } from '../events/parts'
import '../events/events.css'

export const meta = { page: 'system', tab: 'event-rules', name: '告警规则', order: 50, need: 'system:manage' }

const LEVELS = [['URGENT', '紧急'], ['IMPORTANT', '重要'], ['NORMAL', '一般']]
const OPERATORS = [['GT', '高于'], ['GE', '达到'], ['LT', '低于'], ['LE', '降到'], ['EQ', '等于']]
// 和 docs/02 第 3.3 节的设备类别一致
const DEVICES = [
  ['AC', '空调末端'], ['LIGHT', '智能照明'], ['SMOKE', '烟温探测器'], ['ENV', '环境传感器'], ['METER', '电表'], ['DOOR', '门禁'],
  ['CAMERA', '摄像机'], ['PERIMETER', '周界探测器'],
  ['FAN', '风机'], ['AHU', '空气处理机组'], ['PUMP', '水泵'], ['ELEVATOR', '电梯'], ['CHARGER', '充电桩'], ['GATE', '闸机'],
  ['TRANSFORMER', '变压器'], ['CABINET', '配电柜'], ['PV_INVERTER', '光伏逆变器'], ['BMS', '电池管理系统'], ['PCS', '储能变流器'], ['OTHER', '其他'],
]
const nameOf = (items, code) => items.find(([c]) => c === code)?.[1] || '—'
const lasting = (s) => (s === 0 ? '马上' : s % 60 ? `${num(s)} 秒` : `${num(s / 60)} 分钟`)
/** 这种设备有的测点，没选设备就是全部。一个编码一条，在不同设备上叫法不一样就都写上 */
function pointsOf(points, category) {
  const found = new Map()
  for (const p of points.filter((x) => !category || x.category === category)) {
    const o = found.get(p.code) || { code: p.code, unit: p.unit, names: new Set(), kinds: new Set() }
    o.names.add(p.name)
    o.kinds.add(nameOf(DEVICES, p.category))
    found.set(p.code, o)
  }
  return [...found.values()].map((o) => ({ ...o, name: [...o.names].join('/'), kinds: [...o.kinds].join('、') }))
}
const bodyOf = ({ id, categoryText, levelText, deviceName, ...rule }) => rule

export default function EventRules() {
  const list = useList(listRules)
  const [dialog, setDialog] = useState(null) // { type: edit / delete, row }
  const close = () => setDialog(null)
  const [points, setPoints] = useState([])
  useEffect(() => {
    rulePoints().then(setPoints, () => toast('测点没取到，请刷新页面', 'alarm'))
  }, [])
  const pointName = (c) => pointsOf(points, c.deviceCategory).find((p) => p.code === c.pointCode)?.name || c.pointCode
  const done = (words) => {
    close()
    toast(words, 'success')
    list.reload()
  }
  const toggle = async (r) => {
    try {
      await saveRule(r.id, { ...bodyOf(r), enabled: !r.enabled })
      toast(r.enabled ? '已停用' : '已启用', 'success')
    } catch (e) {
      toast(e.message, 'alarm')
    }
    list.reload()
  }
  const columns = [
    { title: '规则', render: (r) => <b>{r.name}</b> },
    { title: '设备', render: (r) => r.deviceName || (r.condition.deviceCategory ? '全部' + nameOf(DEVICES, r.condition.deviceCategory) : '全部设备') },
    {
      title: '什么时候报',
      render: (r) => <>{pointName(r.condition)} {nameOf(OPERATORS, r.condition.operator)} <b className="num">{r.condition.threshold}{r.condition.unit}</b></>,
    },
    { title: '持续多久', width: 90, render: (r) => lasting(r.durationSeconds) },
    { title: '类别', width: 70, key: 'categoryText' },
    { title: '等级', width: 70, render: (r) => <StatusTag code={r.level} text={r.levelText} /> },
    { title: '启用', width: 70, render: (r) => <span title={r.enabled ? '启用' : '停用'}><Switch on={r.enabled} onChange={() => toggle(r)} /></span> },
    {
      title: '操作',
      width: 100,
      render: (r) => (
        <>
          <button className="link-btn" onClick={() => setDialog({ type: 'edit', row: r })}>修改</button>
          <button className="link-btn danger" onClick={() => setDialog({ type: 'delete', row: r })}>删除</button>
        </>
      ),
    },
  ]
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="告警规则" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar right={<button className="btn pri" onClick={() => setDialog({ type: 'edit', row: null })}>新增规则</button>} />
        <DataTable list={list} columns={columns} empty="还没有告警规则" />
      </Card>
      {dialog?.type === 'edit' && <EditRule row={dialog.row} points={points} onClose={close} onSaved={() => done('已保存')} />}
      {dialog?.type === 'delete' && (
        <Confirm title={`删除“${dialog.row.name}”`} okText="删除" danger onClose={close}
          onOk={async () => {
            await deleteRule(dialog.row.id)
            done('已删除')
          }}>
          以后不再按它报警，已有的事件不变。
        </Confirm>
      )}
    </div>
  )
}

function EditRule({ row, points, onClose, onSaved }) {
  const c = row?.condition
  const [form, setForm] = useState({
    name: row?.name || '', category: row?.category || '', level: row?.level || '', durationSeconds: row?.durationSeconds ?? 60, enabled: row?.enabled ?? true,
    pointCode: c?.pointCode || '', operator: c?.operator || 'GT', threshold: c?.threshold ?? '', unit: c?.unit || '', deviceCategory: c?.deviceCategory || '',
  })
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = {
      name: form.name, category: form.category || null, level: form.level || null, enabled: form.enabled, version: row?.version,
      durationSeconds: form.durationSeconds === '' ? null : Number(form.durationSeconds),
      condition: {
        pointCode: form.pointCode, operator: form.operator, threshold: form.threshold === '' ? null : Number(form.threshold),
        unit: form.unit || null, deviceCategory: form.deviceCategory || null, deviceId: c?.deviceId || null,
      },
    }
    await saveRule(row?.id, body, keyFor(body))
    onSaved()
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const choices = pointsOf(points, form.deviceCategory)
  // 没选设备时写上哪些设备有，不然两个“温度”分不清
  const options = choices.map((p) => [p.code, p.name + (p.unit ? `（${p.unit}）` : '') + (form.deviceCategory ? '' : ' · ' + p.kinds)])
  if (form.pointCode && !choices.some((p) => p.code === form.pointCode)) options.push([form.pointCode, form.pointCode])
  const pickDevice = (e) => {
    const deviceCategory = e.target.value
    const still = pointsOf(points, deviceCategory).some((p) => p.code === form.pointCode)
    setForm({ ...form, deviceCategory, ...(still ? {} : { pointCode: '', unit: '' }) })
  }
  const pickPoint = (e) => setForm({ ...form, pointCode: e.target.value, unit: choices.find((p) => p.code === e.target.value)?.unit || '' })
  return (
    <Modal title={row ? '修改规则' : '新增规则'} icon="BellRing" width={560} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <Field label="规则名称（也是事件名称）" required error={fields.name}>
          <input className="inp" autoFocus maxLength={80} value={form.name} onChange={edit('name')} />
        </Field>
        <div className="ev-two">
          <Pick label="类别" required error={fields.category} value={form.category} onChange={edit('category')} items={CATEGORIES} />
          <Pick label="等级" required error={fields.level} value={form.level} onChange={edit('level')} items={LEVELS} />
          {row?.deviceName ? <Field label="设备"><input className="inp" readOnly value={row.deviceName} /></Field> : (
            <Field label="哪种设备">
              <select className="inp" value={form.deviceCategory} onChange={pickDevice}>
                <option value="">全部设备</option>
                {DEVICES.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
              </select>
            </Field>
          )}
          <Pick label="测点" required error={fields['condition.pointCode']} value={form.pointCode} onChange={pickPoint} items={options} />
          <Field label="比较" required error={fields['condition.operator']}>
            <select className="inp" value={form.operator} onChange={edit('operator')}>
              {OPERATORS.map(([k, name]) => <option key={k} value={k}>{name}</option>)}
            </select>
          </Field>
          <Field label={'阈值' + (form.unit ? `（${form.unit}）` : '')} required error={fields['condition.threshold']}>
            <input className="inp" type="number" step="any" value={form.threshold} onChange={edit('threshold')} />
          </Field>
          <Field label="持续多少秒才报" required error={fields.durationSeconds}>
            <input className="inp" type="number" min={0} max={86400} step={1} value={form.durationSeconds} onChange={edit('durationSeconds')} />
          </Field>
        </div>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn pri" disabled={busy}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </form>
    </Modal>
  )
}
