// AI 模型：登记、测试连接、启用停用、评测结果
import { useEffect, useRef, useState } from 'react'
import {
  deleteModel, disableModel, enableModel, listEvaluations, listModels, saveEvaluation, saveModel, testModel,
} from '../../api/ai'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { dateTime, num } from '../../format'
import {
  Card, Confirm, DataTable, Empty, ErrorBox, Field, FilterBar, Loading, Modal, StatusTag, useList, useSubmit,
} from '../../components/base'

export const meta = { page: 'system', tab: 'models', name: 'AI 模型', order: 50, need: 'system:manage' }

const KINDS = [['CHAT', '对话'], ['DETECT', '视频检测'], ['FORECAST', '负荷预测'], ['DIAGNOSE', '设备诊断']]
const STATUSES = [['UNCONFIGURED', '未配置'], ['NEED_KEY', '待填密钥'], ['UNTESTED', '待测试'], ['TESTED', '测试通过'], ['ENABLED', '已启用'], ['TEST_FAILED', '测试失败']]
const TONE = { ENABLED: 'ENABLED', TESTED: 'NORMAL', TEST_FAILED: 'FAILED', NEED_KEY: 'PENDING', UNTESTED: 'PENDING' }
const METRICS = [['ACCURACY', '准确率', '%'], ['PRECISION', '精确率', '%'], ['RECALL', '召回率', '%'], ['MAP', '平均精度', '%'], ['MAPE', '平均误差率', '%'], ['MAE', '平均误差', '']]
const result = (e) => `${e.metricText} ${num(e.value, 1)}${e.percent ? '%' : ''}`

export default function Models() {
  const list = useList(listModels)
  const [dialog, setDialog] = useState(null) // { type: edit / remove / stop / evaluate, row }
  const [working, setWorking] = useState(null) // 正在测试或启用的模型
  const close = () => setDialog(null)
  const done = (text) => {
    close()
    toast(text, 'success')
    list.reload()
  }
  const act = async (row, action) => {
    setWorking(row.id)
    try {
      await action()
    } catch (e) {
      toast(e.message, 'alarm')
    } finally {
      setWorking(null)
      list.reload()
    }
  }
  const test = (row) => act(row, async () => {
    const m = await testModel(row.id)
    if (m.lastTestError) toast(`${row.name}：${m.lastTestError}`, 'alarm')
    else toast('测试通过', 'success')
  })
  const enable = (row) => act(row, async () => {
    await enableModel(row.id)
    toast('已启用', 'success')
  })

  const columns = [
    {
      title: '模型',
      render: (r) => (
        <>
          <b>{r.name}</b>
          <div className="muted">{[r.provider, r.modelCode].filter(Boolean).join(' · ')}</div>
        </>
      ),
    },
    { title: '种类', width: 90, render: (r) => <span className={'tag ' + (r.kind === 'CHAT' ? 'purple' : 'green')}>{r.kindText}</span> },
    { title: '版本', width: 100, key: 'version' },
    { title: '服务地址', render: (r) => <span style={{ wordBreak: 'break-all' }}>{r.baseUrl || '—'}</span> },
    { title: '今日调用', width: 80, align: 'right', render: (r) => num(r.todayCallCount) },
    {
      title: '最近评测',
      width: 150,
      render: (r) => r.evaluation
        ? <>{result(r.evaluation)}<div className="muted">{num(r.evaluation.sampleCount)} 个样本</div></>
        : '未评测',
    },
    {
      title: '状态',
      width: 170,
      render: (r) => (
        <>
          <StatusTag code={TONE[r.status]} text={r.statusText} />
          {r.lastTestError && <div className="muted">{r.lastTestError}</div>}
        </>
      ),
    },
    {
      title: '操作',
      width: 230,
      render: (r) => {
        const busy = working === r.id
        const ready = !['UNCONFIGURED', 'NEED_KEY'].includes(r.status)
        return (
          <>
            {ready && <button className="link-btn" disabled={!!working} onClick={() => test(r)}>{busy ? '请稍候…' : '测试'}</button>}
            {r.status === 'TESTED' && <button className="link-btn" disabled={!!working} onClick={() => enable(r)}>启用</button>}
            {r.status === 'ENABLED' && <button className="link-btn" disabled={!!working} onClick={() => setDialog({ type: 'stop', row: r })}>停用</button>}
            <button className="link-btn" onClick={() => setDialog({ type: 'edit', row: r })}>修改</button>
            <button className="link-btn" onClick={() => setDialog({ type: 'evaluate', row: r })}>评测</button>
            {r.status !== 'ENABLED' && <button className="link-btn danger" onClick={() => setDialog({ type: 'remove', row: r })}>删除</button>}
          </>
        )
      },
    },
  ]
  const filtered = list.query.kind || list.query.status
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="AI 模型" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar right={<button className="btn pri" onClick={() => setDialog({ type: 'edit', row: {} })}>登记模型</button>}>
          <select className="inp" aria-label="种类" value={list.query.kind || ''} onChange={(e) => list.setFilter({ kind: e.target.value })}>
            <option value="">全部种类</option>
            {KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
          <select className="inp" aria-label="状态" value={list.query.status || ''} onChange={(e) => list.setFilter({ status: e.target.value })}>
            <option value="">全部状态</option>
            {STATUSES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
        </FilterBar>
        <DataTable list={list} columns={columns} empty={filtered ? '没有找到' : '还没有登记模型'} />
      </Card>
      {dialog?.type === 'edit' && <EditModel row={dialog.row} onClose={close} onSaved={() => done('已保存')} />}
      {dialog?.type === 'evaluate' && <Evaluations row={dialog.row} onClose={close} onSaved={list.reload} />}
      {dialog?.type === 'stop' && (
        <Confirm title={`停用“${dialog.row.name}”`} okText="停用" danger onClose={close}
          onOk={async () => {
            await disableModel(dialog.row.id)
            done('已停用')
          }}>
          {dialog.row.kind === 'CHAT' ? '停用后 AI 助手不能回答问题。' : '停用后不再给出新的结果。'}
        </Confirm>
      )}
      {dialog?.type === 'remove' && (
        <Confirm title={`删除“${dialog.row.name}”`} okText="删除" danger onClose={close}
          onOk={async () => {
            await deleteModel(dialog.row.id)
            done('已删除')
          }}>
          删除后不能恢复。
        </Confirm>
      )}
    </div>
  )
}

function EditModel({ row, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: row.name || '', kind: row.kind || 'CHAT', provider: row.provider || '', baseUrl: row.baseUrl || '',
    modelCode: row.modelCode || '', version: row.version || '', needsKey: row.needsKey ?? true, apiKey: '',
  })
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = { ...form, apiKey: form.apiKey.trim() || null } // null 表示不改
    await saveModel(row.id, body, keyFor(body))
    onSaved()
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const chat = form.kind === 'CHAT'
  return (
    <Modal title={row.id ? '修改模型' : '登记模型'} icon="BrainCircuit" width={560} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 14 }}>
          <Field label="模型名称" required error={fields.name}>
            <input className="inp" name="name" autoFocus maxLength={80} value={form.name} onChange={edit('name')} />
          </Field>
          <Field label="版本" required error={fields.version}>
            <input className="inp" name="version" maxLength={40} value={form.version} onChange={edit('version')} />
          </Field>
          <Field label="种类" required error={fields.kind}>
            <select className="inp" name="kind" value={form.kind} onChange={edit('kind')}>
              {KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </Field>
          <Field label="提供方" error={fields.provider}>
            <input className="inp" name="provider" maxLength={40} value={form.provider} onChange={edit('provider')} />
          </Field>
        </div>
        <Field label="服务地址" error={fields.baseUrl}>
          <input className="inp" name="baseUrl" maxLength={300} placeholder="https://模型服务地址/v1" value={form.baseUrl} onChange={edit('baseUrl')} />
        </Field>
        <Field label="模型标识" required={chat && !!form.baseUrl} error={fields.modelCode}>
          <input className="inp" name="modelCode" maxLength={100} placeholder="服务端的模型名" value={form.modelCode} onChange={edit('modelCode')} />
        </Field>
        <label className="row" style={{ fontSize: 13, marginBottom: 14 }}>
          <input type="checkbox" checked={form.needsKey} onChange={(e) => setForm({ ...form, needsKey: e.target.checked, apiKey: '' })} />
          调用要用密钥
        </label>
        {form.needsKey && (
          <Field label="密钥" error={fields.apiKey}>
            <input className="inp" name="apiKey" type="password" autoComplete="new-password" maxLength={500}
              placeholder={row.hasApiKey ? '已设置，不填就不改；换了服务地址要重填' : ''} value={form.apiKey} onChange={edit('apiKey')} />
          </Field>
        )}
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn pri" disabled={busy}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </form>
    </Modal>
  )
}

function Evaluations({ row, onClose, onSaved }) {
  const blank = { datasetName: '', sampleCount: '', metric: 'ACCURACY', value: '', date: '' }
  const [form, setForm] = useState(blank)
  const [history, setHistory] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const keyFor = useRef(newKeeper()).current
  const load = () => {
    setLoadError(null)
    listEvaluations(row.id).then(setHistory, setLoadError)
  }
  useEffect(load, [row.id])
  const { busy, fields, error, submit } = useSubmit(async () => {
    const { date, ...rest } = form
    const body = {
      ...rest,
      sampleCount: form.sampleCount === '' ? null : Number(form.sampleCount),
      value: form.value === '' ? null : Number(form.value),
      evaluatedAt: date ? date + 'T00:00:00+08:00' : null,
    }
    await saveEvaluation(row.id, body, keyFor(body))
    setForm(blank)
    toast('已保存', 'success')
    load()
    onSaved()
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const unit = METRICS.find(([k]) => k === form.metric)[2]
  return (
    <Modal title={`${row.name} 评测`} icon="ClipboardCheck" width={720} onClose={busy ? undefined : onClose}>
      <form onSubmit={submit}>
        <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr 1fr 1fr 1.2fr', columnGap: 10 }}>
          <Field label="数据集" required error={fields.datasetName}>
            <input className="inp" name="datasetName" autoFocus maxLength={100} value={form.datasetName} onChange={edit('datasetName')} />
          </Field>
          <Field label="样本数" required error={fields.sampleCount}>
            <input className="inp" name="sampleCount" type="number" min={1} step={1} value={form.sampleCount} onChange={edit('sampleCount')} />
          </Field>
          <Field label="指标" required error={fields.metric}>
            <select className="inp" name="metric" value={form.metric} onChange={edit('metric')}>
              {METRICS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </Field>
          <Field label={unit ? `结果（${unit}）` : '结果'} required error={fields.value}>
            <input className="inp" name="value" type="number" min={0} step="any" value={form.value} onChange={edit('value')} />
          </Field>
          <Field label="评测日期" required error={fields.evaluatedAt}>
            <input className="inp" name="date" type="date" value={form.date} onChange={edit('date')} />
          </Field>
        </div>
        {error && <div className="form-error" role="alert">{error.message}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 12 }}>
          <button className="btn pri" disabled={busy}>{busy ? '保存中…' : '登记评测'}</button>
        </div>
      </form>
      {loadError ? <ErrorBox error={loadError} onRetry={load} /> : (
        <Loading on={!history} style={{ minHeight: 80 }}>
          {history?.length === 0 && <Empty text="还没有评测" />}
          {history?.length > 0 && (
            <table className="tbl">
              <thead><tr><th>评测日期</th><th>数据集</th><th>样本数</th><th>结果</th></tr></thead>
              <tbody>
                {history.map((e) => (
                  <tr key={e.id}>
                    <td>{dateTime(e.evaluatedAt).slice(0, 10)}</td>
                    <td>{e.datasetName}</td>
                    <td>{num(e.sampleCount)}</td>
                    <td>{result(e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Loading>
      )}
    </Modal>
  )
}
