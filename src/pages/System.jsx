import { useMemo, useState } from 'react'
import {
  Card,
  Seg,
  Modal,
  Switch,
  usePaged,
  Pager,
  SearchBox,
  Sel,
  Loading,
  Empty,
  FilterBar,
  downloadCSV,
} from '../components/common'
import Icon from '../components/Icon'
import LocalModels from '../components/LocalModels'
import ModelManagement from '../components/ModelManagement'
import { useStore, actions, businessBackup, toast, SIM_DATE, go, ui, PARK_NAME } from '../store'
import { users as genUsers, MODULES, ROLE_DEF, ROLES, opLogs, dayOf } from '../data/history'

function roster(s) {
  const edited = s.sys.users || {}
  const lastLogins = new Map()
  for (const row of s.logs) {
    if (row.sys !== '系统' || row.ok === false) continue
    const account = row.text.match(/^用户 (.+) 登录系统$/)?.[1]
    if (account && !lastLogins.has(account)) lastLogins.set(account, SIM_DATE + ' ' + row.time.slice(0, 5))
  }
  return [...genUsers(), ...(s.sys.added || [])].map((u) => ({
    ...u,
    ...(edited[u.id] || {}),
    last: lastLogins.get(u.id) ?? u.last,
  }))
}

function Users() {
  const s = useStore()
  const patch = s.sys.users || {}
  const all = roster(s)
  const [role, setRole] = useState('全部角色')
  const [st, setSt] = useState('全部状态')
  const [q, setQ] = useState('')
  const [ed, setEd] = useState(null)
  const list = all.filter(
    (u) =>
      (role === '全部角色' || u.role === role) &&
      (st === '全部状态' || (st === '启用') === u.on) &&
      (!q || (u.id + u.name + u.dept).includes(q.trim())),
  )
  const pg = usePaged(list, 10)
  const save = () => {
    if (!ed.name.trim() || !ed.id.trim()) return toast('请填写账号和姓名', 'info')
    const normalized = { ...ed, id: ed.id.trim(), name: ed.name.trim(), dept: ed.dept.trim(), phone: ed.phone.trim() }
    if (normalized.phone && !/^1[3-9]\d(?:\d{4}|\*{4})\d{4}$/.test(normalized.phone))
      return toast('请核对手机号码', 'info')
    if (ed.isNew) {
      if (all.some((u) => u.id.toLowerCase() === normalized.id.toLowerCase())) return toast('账号已存在', 'info')
      actions.sys(
        { added: [...(s.sys.added || []), { ...normalized, isNew: undefined, on: true, last: '—' }] },
        `新增用户 ${ed.name}（${ed.id}），角色：${ed.role}`,
      )
    } else
      actions.sys(
        {
          users: {
            ...patch,
            [ed.id]: {
              ...patch[ed.id],
              name: normalized.name,
              dept: normalized.dept,
              role: ed.role,
              phone: normalized.phone,
            },
          },
        },
        `修改用户 ${ed.name}（${ed.id}）信息，角色：${ed.role}`,
      )
    setEd(null)
  }
  return (
    <>
      <FilterBar
        right={
          <>
            <button
              className="btn sm"
              onClick={() => {
                downloadCSV('用户列表.csv', [
                  ['账号', '姓名', '部门', '角色', '手机', '状态', '最近登录'],
                  ...list.map((u) => [u.id, u.name, u.dept, u.role, u.phone, u.on ? '启用' : '停用', u.last]),
                ])
                toast(`已导出 ${list.length} 个用户`, 'success')
              }}
            >
              <Icon name="Download" size={13} />
              导出
            </button>
            <button
              className="btn sm pri"
              onClick={() => setEd({ isNew: true, id: '', name: '', dept: '运维中心', role: '运维人员', phone: '' })}
            >
              <Icon name="UserPlus" size={13} />
              新增用户
            </button>
          </>
        }
      >
        <Sel
          value={role}
          onChange={(v) => {
            setRole(v)
            pg.reset()
          }}
          items={['全部角色', ...ROLES]}
        />
        <Sel
          value={st}
          onChange={(v) => {
            setSt(v)
            pg.reset()
          }}
          items={['全部状态', '启用', '停用']}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v)
            pg.reset()
          }}
          placeholder="账号 / 姓名 / 部门"
        />
      </FilterBar>
      <Loading on={pg.loading}>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>账号</th>
              <th>姓名</th>
              <th>部门</th>
              <th>角色</th>
              <th>手机</th>
              <th>最近登录</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((u) => (
              <tr key={u.id}>
                <td className="num">{u.id}</td>
                <td>
                  <b>{u.name}</b>
                </td>
                <td>{u.dept}</td>
                <td>
                  <span className="tag blue">{u.role}</span>
                </td>
                <td className="num">{u.phone}</td>
                <td className="num">{u.last}</td>
                <td>
                  {u.id === 'admin' ? (
                    <span className="tag green">启用</span>
                  ) : (
                    <Switch
                      on={u.on}
                      onChange={(v) =>
                        actions.sys(
                          { users: { ...patch, [u.id]: { ...(patch[u.id] || {}), on: v } } },
                          `${v ? '启用' : '停用'}用户 ${u.name}（${u.id}）`,
                        )
                      }
                    />
                  )}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="link" onClick={() => setEd({ ...u })}>
                    编辑
                  </button>
                  {u.id !== 'admin' && (
                    <button
                      className="link"
                      style={{ marginLeft: 10 }}
                      title="需在统一身份平台办理"
                      onClick={() => toast('此处只管理人员档案。平台登录密码由部署管理员设置。', 'info')}
                    >
                      重置密码
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty />}
      </Loading>
      <Pager pg={pg} />
      {ed && (
        <Modal
          title={ed.isNew ? '新增用户' : `编辑用户 · ${ed.id}`}
          icon="UserCog"
          width={480}
          onClose={() => setEd(null)}
          foot={
            <>
              <button className="btn" onClick={() => setEd(null)}>
                取消
              </button>
              <button className="btn pri" onClick={save}>
                保存
              </button>
            </>
          }
        >
          <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', gap: 10, alignItems: 'center' }}>
            <span className="muted">账号 *</span>
            <input
              disabled={!ed.isNew}
              value={ed.id}
              onChange={(e) => setEd({ ...ed, id: e.target.value })}
              className="inp"
            />
            <span className="muted">姓名 *</span>
            <input value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} className="inp" />
            <span className="muted">部门</span>
            <input value={ed.dept} onChange={(e) => setEd({ ...ed, dept: e.target.value })} className="inp" />
            <span className="muted">角色</span>
            <select
              className="inp"
              disabled={ed.id === 'admin'}
              value={ed.role}
              onChange={(e) => setEd({ ...ed, role: e.target.value })}
            >
              {ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <span className="muted">手机</span>
            <input value={ed.phone} onChange={(e) => setEd({ ...ed, phone: e.target.value })} className="inp" />
          </div>
        </Modal>
      )}
    </>
  )
}

function Roles() {
  const s = useStore()
  const saved = s.sys.roles || ROLE_DEF
  const [m, setM] = useState(saved)
  const [cur, setCur] = useState('值班调度')
  const cnt = useMemo(() => {
    const c = {}
    roster(s).forEach((u) => {
      c[u.role] = (c[u.role] || 0) + 1
    })
    return c
  }, [s.sys.users, s.sys.added])
  const dirty = JSON.stringify(m) !== JSON.stringify(saved)
  const tog = (r, mod) => {
    if (r === '超级管理员') return toast('超级管理员拥有全部权限，不可修改', 'info')
    setM({ ...m, [r]: m[r].includes(mod) ? m[r].filter((x) => x !== mod) : [...m[r], mod] })
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '240px 1fr', gap: 16 }}>
      <div>
        {ROLES.map((r) => (
          <div
            key={r}
            className="row al"
            style={{ padding: '9px 10px', background: cur === r ? 'var(--sg-100)' : undefined, borderRadius: 8 }}
            onClick={() => setCur(r)}
          >
            <Icon name="Shield" size={16} color="#0a8f80" />
            <b className="grow">{r}</b>
            <span className="muted num">{cnt[r] || 0} 人</span>
          </div>
        ))}
      </div>
      <div>
        <div className="row" style={{ marginBottom: 10 }}>
          <b style={{ fontSize: 15 }}>{cur}</b>
          <span className="muted" style={{ fontSize: 12.5 }}>
            · 功能权限 {m[cur].length}/{MODULES.length}
          </span>
          <div className="row" style={{ marginLeft: 'auto', gap: 8 }}>
            <button className="btn sm" disabled={!dirty} onClick={() => setM(saved)}>
              撤销修改
            </button>
            <button
              className="btn sm pri"
              disabled={!dirty}
              onClick={() => actions.sys({ roles: m }, `保存角色权限配置（${cur}）`)}
            >
              保存
            </button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
          {MODULES.map((mod) => {
            const on = m[cur].includes(mod)
            return (
              <label
                key={mod}
                className="row"
                style={{
                  gap: 8,
                  padding: '10px 12px',
                  border: '1px solid ' + (on ? 'var(--sg-300)' : 'var(--line)'),
                  borderRadius: 8,
                  cursor: 'pointer',
                  background: on ? 'var(--sg-50)' : '#fff',
                  opacity: cur === '超级管理员' ? 0.7 : 1,
                }}
              >
                <input type="checkbox" checked={on} onChange={() => tog(cur, mod)} />
                {mod}
              </label>
            )
          })}
        </div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
          数据权限：
          {cur === '运维人员' || cur === '安保人员'
            ? '仅本人负责的工单与事件'
            : cur === '访客审批员'
              ? '仅本人受访的访客预约'
              : '全园区'}
          。配置保存至当前工作区。
        </div>
      </div>
    </div>
  )
}

function Logs() {
  const s = useStore()
  const live = s.logs.map((l) => ({
    date: SIM_DATE,
    time: l.time,
    user: l.user || '管理员 admin',
    text: l.text,
    sys: l.sys,
    ip: '本机',
    ok: l.ok !== false,
    live: true,
  }))
  const all = [...live, ...opLogs()].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
  const [day, setDay] = useState('全部日期')
  const [sys, setSys] = useState('全部模块')
  const [usr, setUsr] = useState('全部用户')
  const [q, setQ] = useState('')
  const list = all.filter(
    (l) =>
      (day === '全部日期' || l.date === day) &&
      (sys === '全部模块' || l.sys === sys) &&
      (usr === '全部用户' || l.user === usr) &&
      (!q || l.text.includes(q.trim())),
  )
  const pg = usePaged(list, 15)
  return (
    <>
      <FilterBar
        right={
          <button
            className="btn sm"
            onClick={() => {
              downloadCSV('操作日志.csv', [
                ['日期', '时间', '用户', '模块', '操作内容', '来源', '结果'],
                ...list.map((l) => [l.date, l.time, l.user, l.sys, l.text, l.ip, l.ok ? '成功' : '失败']),
              ])
              toast(`已导出 ${list.length} 条日志`, 'success')
            }}
          >
            <Icon name="Download" size={13} />
            导出
          </button>
        }
      >
        <Sel
          value={day}
          onChange={(v) => {
            setDay(v)
            pg.reset()
          }}
          items={['全部日期', ...Array.from({ length: 15 }, (_, i) => dayOf(i))]}
        />
        <Sel
          value={sys}
          onChange={(v) => {
            setSys(v)
            pg.reset()
          }}
          items={['全部模块', ...new Set(all.map((l) => l.sys))]}
        />
        <Sel
          value={usr}
          onChange={(v) => {
            setUsr(v)
            pg.reset()
          }}
          items={['全部用户', ...new Set(all.map((l) => l.user))]}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v)
            pg.reset()
          }}
          placeholder="操作内容"
        />
      </FilterBar>
      <Loading on={pg.loading}>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>时间</th>
              <th>用户</th>
              <th>模块</th>
              <th>操作内容</th>
              <th>来源</th>
              <th>结果</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((l, i) => (
              <tr key={i}>
                <td className="num">
                  {l.date} {l.time}
                </td>
                <td>{l.user}</td>
                <td>
                  <span className="tag gray">{l.sys}</span>
                </td>
                <td>{l.text}</td>
                <td className="num muted">{l.ip}</td>
                <td>
                  <span className={'tag ' + (l.ok ? 'green' : 'red')}>{l.ok ? '成功' : '失败'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty />}
      </Loading>
      <Pager pg={pg} sizes={[15, 30, 50]} />
    </>
  )
}

function Settings({ provider }) {
  const s = useStore()
  const sy = s.sys
  const [confirm, setConfirm] = useState(false)
  const [backup, setBackup] = useState(businessBackup)
  const saveBackup = () => {
    if (actions.backupBusiness()) setBackup(businessBackup())
    setConfirm(false)
  }
  const Row = ({ t, d, children }) => (
    <div className="row" style={{ padding: '12px 0', borderBottom: '1px dashed var(--line)' }}>
      <div className="grow">
        <b>{t}</b>
        {d && (
          <div className="muted" style={{ fontSize: 12.5 }}>
            {d}
          </div>
        )}
      </div>
      {children}
    </div>
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
      {!s.inDemo && <LocalModels key={provider} provider={provider} />}
      <div>
        <div className="muted" style={{ marginBottom: 4 }}>
          基本信息
        </div>
        <div className="kv" style={{ gap: '10px 16px', fontSize: 13.5, marginBottom: 18 }}>
          <span>园区名称</span>
          <span>{PARK_NAME}</span>
          <span>业务日期</span>
          <span>{SIM_DATE}</span>
          <span>运行方式</span>
          <span>本机工作区</span>
          <span>数据来源</span>
          <span>内置业务场景库、工作区登记记录</span>
          <span>数据保存</span>
          <span>当前浏览器</span>
          <span>连接状态</span>
          <span>离线运行，未连接现场设备及外部消息服务</span>
        </div>
        <div className="muted" style={{ marginBottom: 4 }}>
          预警通知渠道偏好
        </div>
        {[
          ['app', '移动 APP 推送'],
          ['sms', '短信'],
          ['screen', '指挥大屏'],
          ['voice', '语音电话（紧急事件）'],
        ].map(([kk, n]) => (
          <Row key={kk} t={n}>
            <Switch
              on={sy.push[kk]}
              onChange={(v) =>
                actions.sys({ push: { ...sy.push, [kk]: v } }, `通知偏好已更新：${n}${v ? '已选用' : '已取消'}`)
              }
            />
          </Row>
        ))}
        <Row t="页面数据刷新间隔" d="设置运行指标的刷新频率">
          <Sel
            value={sy.refresh + ' 秒'}
            onChange={(v) => actions.sys({ refresh: parseInt(v) }, `数据刷新间隔已设为 ${v}`)}
            items={['1 秒', '5 秒', '10 秒', '30 秒']}
          />
        </Row>
      </div>
      <div>
        <div className="muted" style={{ marginBottom: 4 }}>
          工作区偏好
        </div>
        <Row t="页头显示业务日期" d="查看当前工作区所属的业务日">
          <Switch on={sy.showDate} onChange={(v) => actions.sys({ showDate: v }, `业务日期已${v ? '显示' : '隐藏'}`)} />
        </Row>
        <Row t="页头显示演示场景" d="也可按 Ctrl+Shift+D 打开">
          <Switch
            on={sy.showScenes}
            onChange={(v) => actions.sys({ showScenes: v }, `演示场景入口已${v ? '显示' : '隐藏'}`)}
          />
        </Row>
        <Row t="演示场景" d="选择场景，按讲解步骤自动操作，退出后返回当前工作区">
          <button className="btn sm" onClick={() => ui.emit('openPicker')}>
            <Icon name="Presentation" size={13} />
            打开演示场景
          </button>
        </Row>
        <Row t="本机业务备份" d={backup
          ? new Date(backup.savedAt).toLocaleString('zh-CN', { hour12: false }) + ' · ' + backup.data.events.length + ' 条事件 · 策略' + (backup.data.energy.strategy ? '已采纳' : '未采纳')
          : '在当前浏览器保留一份业务进度，不包含账号和系统设置'}>
          {backup && <button className="btn sm" disabled={s.inDemo} onClick={() => setConfirm('restore')}>恢复备份</button>}
          <button className="btn sm" disabled={s.inDemo} onClick={() => backup ? setConfirm('replace') : saveBackup()}>
            <Icon name="Save" size={13} />保存备份
          </button>
        </Row>
        <Row t="还原业务快照" d="回到 14:30，能源策略恢复为未采纳，保留账号与系统设置">
          <button className="btn sm" disabled={s.inDemo} onClick={() => setConfirm('reset')}>
            <Icon name="RotateCcw" size={13} />
            还原
          </button>
        </Row>
      </div>
      {confirm && (
        <Modal
          title={confirm === 'replace' ? '更新本机业务备份？' : confirm === 'restore' ? '确认恢复本机备份？' : '确认还原本期业务快照？'}
          icon="TriangleAlert"
          width={420}
          onClose={() => setConfirm(false)}
          foot={
            <>
              <button className="btn" onClick={() => setConfirm(false)}>
                取消
              </button>
              <button
                className="btn pri"
                onClick={() => {
                  if (confirm === 'replace') return saveBackup()
                  if (actions.reset(confirm === 'restore')) {
                    setConfirm(false)
                    go('#/home')
                  }
                }}
              >
                {confirm === 'replace' ? '确认更新' : confirm === 'restore' ? '确认恢复' : '确认还原'}
              </button>
            </>
          }
        >
          {confirm === 'replace' ? '当前业务进度将覆盖上次备份，正在使用的业务记录保持不变。' :
            <>当前访客登记、工单、处置进度、能源策略、控制记录、操作日志和助手会话将被{confirm === 'restore' ? '本机备份' : '本期初始记录'}替换。
              {backup ? '本机备份、账号和系统设置会保留。' : '当前没有备份。如需保留进度，请先取消并保存备份。'}</>}
        </Modal>
      )}
    </div>
  )
}

export default function System({ params }) {
  const tab = params[0] || 'users'
  return (
    <div className="page">
      <Card
        title="系统管理"
        sub={tab === 'models' ? '小模型 + 大模型 · 分层架构' : undefined}
        right={
          <Seg
            items={[
              ['users', '用户管理'],
              ['roles', '角色权限'],
              ['logs', '操作日志'],
              ['models', 'AI 模型管理'],
              ['settings', '系统设置'],
            ]}
            value={tab}
            onChange={(t) => go('#/system/' + t)}
          />
        }
      >
        {tab === 'users' ? <Users /> : tab === 'roles' ? <Roles /> : tab === 'logs' ? <Logs /> :
          tab === 'models' ? <ModelManagement /> : <Settings provider={params[1]} />}
      </Card>
    </div>
  )
}
