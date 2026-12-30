// 公共组件，各页面都从这里拿
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { shortId } from '../format'
import { LOGIN_EXPIRED } from '../api/request'
import { leaving, toast } from '../bus'

export function Card({ title, sub, right, children, className = '', style, bodyStyle, id }) {
  return (
    <div className={'card ' + className} style={style} id={id}>
      {title && (
        <div className="card-h">
          <h3>{title}</h3>
          {sub && <span className="sub">{sub}</span>}
          {right && <div className="r">{right}</div>}
        </div>
      )}
      <div className="card-b" style={bodyStyle}>
        {children}
      </div>
    </div>
  )
}

export function Seg({ items, value, onChange }) {
  return (
    <div className="seg">
      {items.map((it) => {
        const [k, l] = Array.isArray(it) ? it : [it, it]
        return (
          <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
            {l}
          </button>
        )
      })}
    </div>
  )
}

export function Mini({ label, value, unit, color = 'var(--t1)', sub }) {
  return (
    <div className="stat">
      <span className="l">{label}</span>
      <span className="v" style={{ color }}>
        {value}
        <small style={{ fontSize: 12, color: 'var(--t3)', marginLeft: 3, fontWeight: 400 }}>{unit}</small>
      </span>
      {sub && <span className="l">{sub}</span>}
    </div>
  )
}

export function Bar({ v, color }) {
  return (
    <div className="bar">
      <i style={{ width: Math.min(100, v) + '%', background: color }} />
    </div>
  )
}

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]'
const opened = [] // 开着的弹窗，最后一个在最上面

/** 弹窗。Esc、点外面、点 × 都能关；填过东西先问一句。onClose 不给就关不了 */
export function Modal({ title, icon = 'Info', width = 560, onClose, children, foot }) {
  const box = useRef(null)
  const [before] = useState(() => document.activeElement) // 关掉后焦点还给它
  const dirty = useRef(false)
  const [asking, setAsking] = useState(false)
  const leave = () => onClose && (dirty.current ? setAsking(true) : onClose())
  const esc = useRef(leave)
  esc.current = leave
  useEffect(() => {
    const me = box.current
    opened.push(me)
    if (!me.contains(document.activeElement)) me.focus()
    const onKey = (e) => {
      if (opened.at(-1) !== me || me.closest('[inert]') || e.isComposing) return
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        return esc.current()
      }
      if (e.key !== 'Tab') return
      const all = [...me.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent)
      const now = document.activeElement
      const out = !me.contains(now) || now === me
      if (e.shiftKey ? out || now === all[0] : out || now === all.at(-1)) {
        e.preventDefault()
        ;(e.shiftKey ? all.at(-1) : all[0])?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      opened.splice(opened.indexOf(me), 1)
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [])
  // 只有表单里填的算，列表弹窗的筛选框不算
  const filled = (e) => {
    if (e.target.closest('form')) dirty.current = true
  }
  return (
    <>
      <div className="mask" onClick={leave} />
      <div ref={box} tabIndex={-1} className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ width }}>
        <div className="modal-h">
          <Icon name={icon} color="#0a8f80" />
          {title}
          {onClose && (
            <button className="hbtn" aria-label="关闭窗口" style={{ marginLeft: 'auto', color: '#666' }} onClick={leave}>
              <Icon name="X" />
            </button>
          )}
        </div>
        <div className="modal-b" onInput={filled}>{children}</div>
        {foot && (
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, padding: '0 20px 16px' }}>
            {foot}
          </div>
        )}
      </div>
      {asking && (
        <Modal title="还没保存" icon="TriangleAlert" width={360} onClose={() => setAsking(false)}
          foot={
            <>
              <button className="btn" onClick={onClose}>不要了</button>
              <button className="btn pri" autoFocus onClick={() => setAsking(false)}>继续填</button>
            </>
          }>
          关掉后，填的内容就没了。
        </Modal>
      )}
    </>
  )
}

/** 有改动没保存时，去别的页面先问。dirty 变回 false 就不问了 */
export function useLeaveGuard(dirty) {
  useEffect(() => {
    if (!dirty) return
    leaving.guard = true
    const stop = (e) => e.preventDefault() // 关标签页、刷新时由浏览器问
    window.addEventListener('beforeunload', stop)
    return () => {
      leaving.guard = false
      window.removeEventListener('beforeunload', stop)
    }
  }, [dirty])
}

export function Switch({ on, onChange }) {
  return (
    <span
      role="switch"
      aria-checked={!!on}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          onChange(!on)
        }
      }}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!on)
      }}
      style={{
        width: 34,
        height: 19,
        borderRadius: 10,
        background: on ? 'var(--sg-500)' : '#cfd8d6',
        position: 'relative',
        cursor: 'pointer',
        flex: 'none',
        transition: '.2s',
        display: 'inline-block',
      }}
    >
      <i
        style={{
          position: 'absolute',
          top: 2,
          left: on ? 17 : 2,
          width: 15,
          height: 15,
          borderRadius: '50%',
          background: '#fff',
          transition: '.2s',
          boxShadow: '0 1px 2px rgba(0,0,0,.2)',
        }}
      />
    </span>
  )
}

export function Loading({ on, children, style }) {
  return (
    <div className={'ldwrap' + (on ? ' ld' : '')} style={style}>
      {children}
      {on && (
        <div className="ldspin">
          <i />
        </div>
      )}
    </div>
  )
}

export function Empty({ text = '暂无数据', icon = 'Inbox' }) {
  return (
    <div className="empty">
      <Icon name={icon} size={30} />
      <div>{text}</div>
    </div>
  )
}

export function FilterBar({ children, right }) {
  return (
    <div className="row fbar" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
      {children}
      <div className="row" style={{ marginLeft: 'auto', gap: 8 }}>
        {right}
      </div>
    </div>
  )
}

export function Pager({ pg, sizes = [10, 20, 50], compact }) {
  const { page, pages, total, size, setPage, setSize } = pg
  const nums = []
  const lo = Math.max(1, Math.min(page - 2, pages - 4)),
    hi = Math.min(pages, lo + 4)
  for (let i = lo; i <= hi; i++) nums.push(i)
  const b = (on) => ({
    minWidth: 28,
    height: 28,
    padding: '0 6px',
    borderRadius: 6,
    border: '1px solid ' + (on ? 'var(--sg-500)' : 'var(--line)'),
    background: on ? 'var(--sg-600)' : '#fff',
    color: on ? '#fff' : 'var(--t2)',
    fontSize: 12.5,
  })
  return (
    <div
      className="row pager"
      style={{ justifyContent: 'flex-end', gap: 6, padding: '8px 0 0', fontSize: 12.5, flexWrap: 'wrap' }}
    >
      <span className="muted">
        共{' '}
        <b className="num" style={{ color: 'var(--t1)' }}>
          {total.toLocaleString()}
        </b>{' '}
        条
      </span>
      {!compact && (
        <select
          value={size}
          onChange={(e) => setSize(+e.target.value)}
          style={{ height: 28, borderRadius: 6, border: '1px solid var(--line)', padding: '0 6px', fontSize: 12.5 }}
        >
          {sizes.map((s) => (
            <option key={s} value={s}>
              {s} 条/页
            </option>
          ))}
        </select>
      )}
      <button aria-label="上一页" style={b(false)} disabled={page <= 1} onClick={() => setPage(page - 1)}>
        ‹
      </button>
      {lo > 1 && (
        <>
          <button style={b(false)} onClick={() => setPage(1)}>
            1
          </button>
          {lo > 2 && <span className="muted">…</span>}
        </>
      )}
      {nums.map((n) => (
        <button key={n} style={b(n === page)} onClick={() => setPage(n)}>
          {n}
        </button>
      ))}
      {hi < pages && (
        <>
          {hi < pages - 1 && <span className="muted">…</span>}
          <button style={b(false)} onClick={() => setPage(pages)}>
            {pages}
          </button>
        </>
      )}
      <button aria-label="下一页" style={b(false)} disabled={page >= pages} onClick={() => setPage(page + 1)}>
        ›
      </button>
      {!compact && (
        <span className="muted row" style={{ gap: 4 }}>
          跳至
          <input
            type="number"
            aria-label="跳到第几页"
            min="1"
            max={pages}
            defaultValue=""
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const v = Math.min(pages, Math.max(1, +e.target.value || 1))
                setPage(v)
              }
            }}
            style={{ width: 44, height: 28, border: '1px solid var(--line)', borderRadius: 6, padding: '0 4px' }}
          />
          页
        </span>
      )}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder = '搜索', width = 200 }) {
  return (
    <div
      className="row"
      style={{
        border: '1px solid var(--line)',
        borderRadius: 7,
        padding: '0 8px',
        height: 34,
        width,
        background: '#fff',
      }}
    >
      <Icon name="Search" size={14} color="#8a9a98" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{ border: 0, outline: 0, flex: 1, fontSize: 12.5, minWidth: 0 }}
      />
    </div>
  )
}

// —— 列表 ——
const readHash = () => Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''))

/**
 * 列表页通用：条件放在地址里，刷新、从详情返回都不丢；换条件时回到第 1 页；慢的旧结果不会盖掉新的。
 * loader(params, signal) 返回 { items, total }
 */
export function useList(loader, defaults = {}) {
  const [query, setQuery] = useState(() => ({ page: '1', pageSize: '20', ...defaults, ...readHash() }))
  const [state, setState] = useState({ items: [], total: 0, loading: true, error: null })
  const [turn, setTurn] = useState(0)
  const load = useRef(loader)
  load.current = loader

  useEffect(() => {
    const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== ''))
    history.replaceState(null, '', location.hash.split('?')[0] + '?' + q)
    const abort = new AbortController()
    setState((s) => ({ ...s, loading: true, error: null }))
    load.current(query, abort.signal).then(
      (d) => {
        if (abort.signal.aborted) return
        const pages = Math.max(1, Math.ceil(d.total / query.pageSize))
        // 最后一页删空了，退到前一页
        if (+query.page > pages) setQuery((x) => ({ ...x, page: String(pages) }))
        else setState({ items: d.items, total: d.total, loading: false, error: null })
      },
      (e) => abort.signal.aborted || setState({ items: [], total: 0, loading: false, error: e }),
    )
    return () => abort.abort()
  }, [query, turn])

  const pageSize = +query.pageSize
  return {
    ...state,
    query,
    setFilter: useCallback((next) => setQuery((q) => ({ ...q, ...next, page: '1' })), []),
    reload: useCallback(() => setTurn((n) => n + 1), []),
    pager: {
      page: +query.page,
      size: pageSize,
      total: state.total,
      pages: Math.max(1, Math.ceil(state.total / pageSize)),
      setPage: (n) => setQuery((q) => ({ ...q, page: String(n) })),
      setSize: (n) => setQuery((q) => ({ ...q, pageSize: String(n), page: '1' })),
    },
  }
}

/** columns: [{ title, key 或 render(row), width, align }] */
export function DataTable({ list, columns, rowKey = 'id', onRow, empty = '暂无数据' }) {
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />
  return (
    <div className="data-table">
      <Loading on={list.loading} style={{ flex: 1, minHeight: 120, overflow: 'auto' }}>
        <table className="tbl">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.title} style={{ width: c.width, textAlign: c.align }}>{c.title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.items.map((row) => (
              <tr key={row[rowKey]} className={onRow ? 'hov' : ''} onClick={onRow && (() => onRow(row))}>
                {columns.map((c) => (
                  <td key={c.title} style={{ textAlign: c.align }}>{c.render ? c.render(row) : (row[c.key] ?? '—')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!list.loading && !list.items.length && <Empty text={empty} />}
      </Loading>
      {list.total > 0 && <Pager pg={list.pager} sizes={[10, 20, 50, 100]} />}
    </div>
  )
}

/** 输入时不急着查，停 300 毫秒再查 */
export function KeywordBox({ value = '', onSearch, placeholder, width }) {
  const [v, setV] = useState(value)
  useEffect(() => {
    if (v === value) return
    const t = setTimeout(() => onSearch(v), 300)
    return () => clearTimeout(t)
  }, [v, value, onSearch])
  return <SearchBox value={v} onChange={setV} placeholder={placeholder} width={width} />
}

// —— 状态和提示 ——
const TONE = {
  ENABLED: 'green', ONLINE: 'green', SUCCEEDED: 'green', COMPLETED: 'green', APPROVED: 'green', PASSED: 'green',
  PENDING_ARCHIVE: 'green', PENDING_REVIEW: 'purple',
  URGENT: 'red', ALARM: 'red', FAILED: 'red', REJECTED: 'red', DENIED: 'red', HIGH: 'red',
  IMPORTANT: 'orange', PENDING: 'orange', PENDING_ANALYSIS: 'orange', PENDING_NOTIFY: 'orange', PENDING_ACCEPT: 'orange', REPAIRING: 'orange', TIMEOUT: 'orange', MEDIUM: 'orange',
  NORMAL: 'blue', PENDING_DISPATCH: 'blue', PROCESSING: 'blue', HANDLING: 'blue', EN_ROUTE: 'blue', SENT: 'blue', RUNNING: 'blue',
}
/** 状态标签。显示后端给的中文，颜色按状态码定 */
export function StatusTag({ code, text }) {
  return text ? <span className={'tag ' + (TONE[code] || 'gray')}>{text}</span> : '—'
}

/** 没连上，或者服务器正在重启：过会儿自己会好 */
const willRecover = (e) => e.http === 0 || e.http >= 502 || e.code === LOGIN_EXPIRED
const RECOVER_MS = 15_000

/** 出错和重试按钮。没连上的，联网后马上自己重试，没恢复就每 15 秒试一次 */
export function ErrorBox({ error, onRetry }) {
  const retry = useRef(onRetry)
  retry.current = onRetry
  useEffect(() => {
    if (!retry.current || !willRecover(error)) return
    const again = () => document.hidden || retry.current()
    const timer = setInterval(again, RECOVER_MS)
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [error])
  return (
    <div className="empty" role="alert">
      <Icon name="CircleAlert" size={30} />
      <div>{error.message}</div>
      {error.traceId && <div className="muted" style={{ fontSize: 12 }}>问题编号 {error.traceId}</div>}
      {onRetry && <button className="btn" style={{ marginTop: 12 }} onClick={onRetry}>重试</button>}
    </div>
  )
}

export function NoPermission() {
  return <Empty icon="Lock" text="没有权限看这一页，请找管理员开通" />
}

/** 长编号：显示前 8 位，点一下复制全部 */
export function CopyId({ value }) {
  if (!value) return '—'
  const copy = async (e) => {
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(value)
      toast('已复制', 'success')
    } catch {
      toast('复制不了，请手动选中：' + value)
    }
  }
  return (
    <span title={value}>
      {shortId(value)}{' '}
      <button className="link-btn" onClick={copy}>复制</button>
    </span>
  )
}

/** 只读详情弹窗：宽 900，底部只有一个“关闭” */
export function DetailModal({ title, icon, onClose, children }) {
  return (
    <Modal title={title} icon={icon} width={900} onClose={onClose}
      foot={<button className="btn" onClick={onClose}>关闭</button>}>
      {children}
    </Modal>
  )
}

/** 定时取数，只给实时页用。标签页切到后台就停，切回来马上取一次；上一次没取完不会再发 */
export function usePolling(action, ms) {
  const run = useRef(action)
  run.current = action
  useEffect(() => {
    let timer
    let busy = false
    let gone = false
    const tick = async () => {
      clearTimeout(timer)
      if (busy || gone || document.hidden) return
      busy = true
      try {
        await run.current()
      } catch {
        // 出错由 action 自己显示，这里只管下一次照常取
      }
      busy = false
      if (!gone && !document.hidden) timer = setTimeout(tick, ms)
    }
    const onVisible = () => (document.hidden ? clearTimeout(timer) : tick())
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', tick) // 网络恢复马上取，不等下一次
    tick()
    return () => {
      gone = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', tick)
    }
  }, [ms])
}

// —— 表单 ——
export function Field({ label, error, required, children }) {
  return (
    <label className="form-field">
      <span>{label}{required && <i aria-hidden="true"> *</i>}</span>
      {children}
      {error && <em role="alert">{error}</em>}
    </label>
  )
}

/**
 * 提交按钮通用逻辑：提交中不能再点；填错的显示在对应输入框下；其他错误显示在底部。
 * const { busy, fields, error, submit } = useSubmit(async () => {...})
 */
export function useSubmit(action) {
  const [state, setState] = useState({ busy: false, fields: {}, error: null })
  const running = useRef(false)
  const submit = async (e) => {
    e?.preventDefault?.()
    if (running.current) return
    running.current = true
    setState({ busy: true, fields: {}, error: null })
    try {
      await action()
      setState({ busy: false, fields: {}, error: null })
    } catch (err) {
      const fields = err.fields || {}
      setState({ busy: false, fields, error: Object.keys(fields).length ? null : err })
    } finally {
      running.current = false
    }
  }
  return { ...state, submit }
}

/** 确认框。标题写要做什么，children 写后果 */
export function Confirm({ title, children, okText = '确定', danger, onOk, onClose }) {
  const { busy, error, submit } = useSubmit(onOk)
  return (
    <Modal
      title={title}
      icon={danger ? 'TriangleAlert' : 'Info'}
      width={420}
      onClose={busy ? undefined : onClose}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className={'btn ' + (danger ? 'danger' : 'pri')} disabled={busy} onClick={submit}>
            {busy ? '处理中…' : okText}
          </button>
        </>
      }
    >
      {children}
      {error && <div className="form-error" role="alert">{error.message}</div>}
    </Modal>
  )
}
