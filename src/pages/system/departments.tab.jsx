// 部门。也是样板页：别的列表页照着它写。
// 文件放在 pages/<页面>/ 下，名字以 .tab.jsx 结尾，就会自动出现在页面上，不用改公共文件。
import { useEffect, useRef, useState } from 'react'
import { departmentOptions, deleteDepartment, exportDepartments, listDepartments, saveDepartment } from '../../api/system'
import { newKeeper } from '../../api/request'
import { toast } from '../../bus'
import { can, useSession } from '../../session'
import { dateTime } from '../../format'
import { Card, Confirm, DataTable, ErrorBox, Field, FilterBar, KeywordBox, Modal, useList, useSubmit } from '../../components/base'

export const meta = { page: 'system', tab: 'departments', name: '部门', order: 20, need: 'system:manage' }

export default function Departments() {
  const { permissions } = useSession()
  const list = useList(listDepartments)
  const [editing, setEditing] = useState(null)
  const [removing, setRemoving] = useState(null)
  const exporting = useSubmit(() => exportDepartments({ keyword: list.query.keyword, sort: list.query.sort }))
  useEffect(() => {
    if (exporting.error) toast(exporting.error.message, 'alarm')
  }, [exporting.error])

  const columns = [
    { title: '部门名称', key: 'name' },
    { title: '上级部门', key: 'parentName' },
    { title: '人数', key: 'userCount', width: 90 },
    { title: '排序号', key: 'sortNo', width: 90 },
    { title: '创建时间', width: 180, render: (r) => dateTime(r.createdAt) },
    {
      title: '操作',
      width: 120,
      render: (r) => (
        <>
          <button className="link-btn" onClick={() => setEditing(r)}>修改</button>
          <button className="link-btn danger" onClick={() => setRemoving(r)}>删除</button>
        </>
      ),
    },
  ]
  return (
    <div className="page" style={{ height: '100%' }}>
      <Card title="部门" bodyStyle={{ display: 'flex', flexDirection: 'column' }}>
        <FilterBar
          right={
            <>
              {can(permissions, 'data:export') && (
                <button className="btn" disabled={exporting.busy || !list.total} onClick={exporting.submit}>
                  {exporting.busy ? '导出中…' : '导出'}
                </button>
              )}
              <button className="btn pri" onClick={() => setEditing({})}>新增部门</button>
            </>
          }
        >
          <KeywordBox placeholder="部门名称" value={list.query.keyword} onSearch={(keyword) => list.setFilter({ keyword })} />
        </FilterBar>
        <DataTable list={list} columns={columns} empty={list.query.keyword ? '没有找到' : '还没有部门'} />
      </Card>
      {editing && (
        <EditDepartment
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            toast('已保存', 'success')
            list.reload()
          }}
        />
      )}
      {removing && (
        <Confirm
          title={`删除“${removing.name}”`}
          okText="删除"
          danger
          onClose={() => setRemoving(null)}
          onOk={async () => {
            await deleteDepartment(removing.id)
            setRemoving(null)
            toast('已删除', 'success')
            list.reload()
          }}
        >
          删除后不能恢复。
        </Confirm>
      )}
    </div>
  )
}

function EditDepartment({ row, onClose, onSaved }) {
  const [form, setForm] = useState({ name: row.name || '', parentId: row.parentId || '', sortNo: row.sortNo ?? 0 })
  const [options, setOptions] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const keyFor = useRef(newKeeper()).current
  const loadOptions = () => {
    setLoadError(null)
    departmentOptions().then(setOptions, setLoadError)
  }
  useEffect(loadOptions, [])
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = { name: form.name, parentId: form.parentId || null, sortNo: Number(form.sortNo) }
    await saveDepartment(row.id, body, keyFor(body))
    onSaved()
  })
  const edit = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  return (
    <Modal title={row.id ? '修改部门' : '新增部门'} icon="Building2" width={420} onClose={busy ? undefined : onClose}>
      {loadError ? (
        <ErrorBox error={loadError} onRetry={loadOptions} />
      ) : (
        <form onSubmit={submit}>
          <Field label="部门名称" required error={fields.name}>
            <input className="inp" name="name" autoFocus maxLength={60} value={form.name} onChange={edit('name')} />
          </Field>
          <Field label="上级部门" error={fields.parentId}>
            <select className="inp" name="parentId" disabled={!options} value={options ? form.parentId : ''} onChange={edit('parentId')}>
              <option value="">{options ? '没有上级' : '加载中…'}</option>
              {options?.filter((o) => o.id !== row.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
          <Field label="排序号（小的在前）" error={fields.sortNo}>
            <input className="inp" name="sortNo" type="number" min={0} max={9999} value={form.sortNo} onChange={edit('sortNo')} />
          </Field>
          {error && <div className="form-error" role="alert">{error.message}</div>}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>取消</button>
            <button className="btn pri" disabled={busy || !options}>{busy ? '保存中…' : '保存'}</button>
          </div>
        </form>
      )}
    </Modal>
  )
}
