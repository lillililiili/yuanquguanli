// 接入网关：登记网关，发密钥
import { useState } from 'react'
import { deleteGateway, listGateways, listSubsystems, resetGatewaySecret, saveGateway } from '../../api/iot'
import { toast } from '../../bus'
import { dateTime, num } from '../../format'
import { Card, Confirm, Empty, ErrorBox, Field, FilterBar, Loading, Modal, useSubmit } from '../../components/base'
import { useLoad } from '../power/useLoad'
import { Pick } from '../events/PlacePicker'
import { Buttons } from './parts'

export const meta = { page: 'ops', tab: 'gateways', name: '接入网关', order: 50, need: 'system:manage' }

export default function Gateways() {
  const list = useLoad(listGateways)
  const [dialog, setDialog] = useState(null) // { type: edit / reset / delete / secret, row }
  const close = () => setDialog(null)
  const done = (words) => {
    close()
    toast(words, 'success')
    list.reload()
  }
  const secret = (r) => {
    setDialog({ type: 'secret', row: r.gateway, secret: r.secret })
    list.reload()
  }
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="接入网关">
        <FilterBar right={<button className="btn pri" onClick={() => setDialog({ type: 'edit', row: {} })}>新增网关</button>} />
        {list.error ? <ErrorBox error={list.error} onRetry={list.reload} /> : (
          <Loading on={!list.data} style={{ minHeight: 160 }}>
            <table className="tbl">
              <thead><tr><th>编号</th><th>名称</th><th>子系统</th><th>状态</th><th>最近通信</th><th>设备</th><th>测点</th><th style={{ width: 190 }}>操作</th></tr></thead>
              <tbody>
                {list.data?.map((g) => (
                  <tr key={g.id}>
                    <td>{g.code}</td>
                    <td><b>{g.name}</b></td>
                    <td>{g.subsystemName}</td>
                    <td><span className={'tag ' + (g.online ? 'green' : 'gray')}>{g.online ? '在线' : g.lastSeenAt ? '离线' : '没连过'}</span></td>
                    <td className="num">{dateTime(g.lastSeenAt)}</td>
                    <td className="num">{num(g.deviceCount)}</td>
                    <td className="num">{num(g.pointCount)}</td>
                    <td>
                      <button className="link-btn" onClick={() => setDialog({ type: 'edit', row: g })}>修改</button>
                      <button className="link-btn" onClick={() => setDialog({ type: 'reset', row: g })}>重置密钥</button>
                      <button className="link-btn danger" onClick={() => setDialog({ type: 'delete', row: g })}>删除</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.data && !list.data.length && <Empty text="还没有网关" />}
          </Loading>
        )}
      </Card>
      {dialog?.type === 'edit' && <EditGateway row={dialog.row} onClose={close} onSaved={(r) => (r.secret ? secret(r) : done('已保存'))} />}
      {dialog?.type === 'reset' && (
        <Confirm title={`重置“${dialog.row.name}”的密钥`} okText="重置" danger onClose={close}
          onOk={async () => secret(await resetGatewaySecret(dialog.row.id))}>
          旧密钥马上失效。网关换上新密钥前，下次重连会连不上。
        </Confirm>
      )}
      {dialog?.type === 'delete' && (
        <Confirm title={`删除“${dialog.row.name}”`} okText="删除" danger onClose={close}
          onOk={async () => {
            await deleteGateway(dialog.row.id)
            done('已删除')
          }}>
          删除后这个网关不能再连接。
        </Confirm>
      )}
      {dialog?.type === 'secret' && (
        <Modal title="网关密钥" icon="KeyRound" width={520} foot={<button className="btn pri" onClick={close}>我已记下</button>}>
          <Field label="用户名"><input className="inp" readOnly value={dialog.row.code} /></Field>
          <Field label="密钥"><input className="inp" readOnly value={dialog.secret} onFocus={(e) => e.target.select()} /></Field>
          <p className="muted" style={{ marginBottom: 0 }}>密钥只显示这一次，填到网关里。</p>
        </Modal>
      )}
    </div>
  )
}

function EditGateway({ row, onClose, onSaved }) {
  const [form, setForm] = useState({ code: row.code || '', name: row.name || '', subsystemCode: row.subsystemCode || '' })
  const systems = useLoad(listSubsystems)
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = row.id ? { name: form.name, subsystemCode: form.subsystemCode } : form
    onSaved(await saveGateway(row.id, body))
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <Modal title={row.id ? '修改网关' : '新增网关'} icon="Router" width={440} onClose={busy ? undefined : onClose}>
      {systems.error ? <ErrorBox error={systems.error} onRetry={systems.reload} /> : (
        <form onSubmit={submit}>
          <Field label="编号" required error={fields.code}>
            <input className="inp" name="code" autoFocus={!row.id} disabled={!!row.id} maxLength={40} placeholder="如 GW-BA-2" value={form.code} onChange={edit('code')} />
          </Field>
          <Field label="名称" required error={fields.name}>
            <input className="inp" name="name" maxLength={80} value={form.name} onChange={edit('name')} />
          </Field>
          <Pick label="子系统" required error={fields.subsystemCode} value={systems.data ? form.subsystemCode : ''} onChange={edit('subsystemCode')}
            items={(systems.data || []).map((s) => [s.code, s.name])} />
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <Buttons busy={busy} text="保存" onClose={onClose} />
        </form>
      )}
    </Modal>
  )
}
