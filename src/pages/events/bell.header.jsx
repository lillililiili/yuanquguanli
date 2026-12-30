// 页头消息铃铛：自己的站内通知
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { DetailModal, Empty, ErrorBox, Loading, Pager } from '../../components/base'
import { listNotifications, readNotifications } from '../../api/event'
import { subscribe } from '../../api/push'
import { go, toast, ui } from '../../bus'
import { dateTime } from '../../format'
import { useSession } from '../../session'
import './bell.css'

export const meta = { order: 10, need: null }

const PATH = { event: (id) => '#/events/pending/' + id, work_order: (id) => '#/mobile/' + id, maintenance_plan: () => '#/ops/plans' }

export default function BellTool() {
  const { user } = useSession()
  return user.mustChangePassword ? null : <Bell /> // 没改初始密码前，后端不给查
}

function Bell() {
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [list, setList] = useState({ items: null, error: null })
  const box = useRef(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const [fresh, recent] = await Promise.all([listNotifications({ unread: true, pageSize: 1 }), open ? listNotifications({ pageSize: 20 }) : null])
      if (mine !== latest.current) return
      setUnread(fresh.total)
      if (recent) setList({ items: recent.items, error: null })
    } catch (error) {
      if (mine === latest.current) setList((l) => ({ ...l, error }))
    }
  }, [open])
  useEffect(() => {
    load()
    const stop = subscribe('notification', load, load)
    const off = ui.on('unread', setUnread)
    return () => {
      latest.current++
      off()
      stop()
    }
  }, [load])
  useEffect(() => {
    if (!open) return
    const away = (e) => box.current?.contains(e.target) || setOpen(false)
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
    }
  }, [open])

  const read = async (ids) => {
    try {
      setUnread((await readNotifications(ids)).unreadCount)
      load()
    } catch (e) {
      toast(e.message, 'alarm')
    }
  }
  const visit = (n) => {
    if (!n.readAt) read([n.id])
    setOpen(false)
    setAll(false)
    const path = PATH[n.bizType]?.(n.bizId)
    if (path) go(path)
  }
  return (
    <div className="bell" ref={box}>
      <button className="hbtn" title="消息" aria-label={unread ? `消息，${unread} 条未读` : '消息'} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="Bell" size={19} />
        {unread > 0 && <span className="dot">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="menu bell-menu">
          <div className="bell-head"><b>消息</b>{unread > 0 && <button className="link-btn" onClick={() => read()}>全部已读</button>}</div>
          <div className="bell-list">
            {list.error ? <ErrorBox error={list.error} onRetry={load} /> : (
              <Loading on={!list.items} style={{ minHeight: 80 }}>
                {list.items?.map((n) => <Item key={n.id} n={n} onClick={() => visit(n)} />)}
                {list.items && !list.items.length && <Empty text="还没有消息" />}
              </Loading>
            )}
          </div>
          <button className="link-btn bell-all" onClick={() => {
            setOpen(false)
            setAll(true)
          }}>看全部</button>
        </div>
      )}
      {all && <All unread={unread} onVisit={visit} onClose={() => setAll(false)} />}
    </div>
  )
}

const Item = ({ n, onClick }) => (
  <button className={'bell-item' + (n.readAt ? '' : ' new')} onClick={onClick}>
    <b>{n.title}</b><span>{n.content}</span><time className="num">{dateTime(n.createdAt).slice(5, 16)}</time>
  </button>
)

/** 全部消息，翻页看 */
function All({ unread, onVisit, onClose }) {
  const [page, setPage] = useState(1)
  const [d, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => {
    setError(null)
    listNotifications({ page, pageSize: 20 }).then(setData, setError)
  }, [page])
  useEffect(load, [load, unread])
  return (
    <DetailModal title="全部消息" icon="Bell" onClose={onClose}>
      {error ? <ErrorBox error={error} onRetry={load} /> : (
        <Loading on={!d} style={{ minHeight: 160 }}>
          {d?.items.map((n) => <Item key={n.id} n={n} onClick={() => onVisit(n)} />)}
          {d && !d.items.length && <Empty text="还没有消息" />}
          {d?.total > 20 && <Pager compact pg={{ page, size: 20, total: d.total, pages: Math.ceil(d.total / 20), setPage }} />}
        </Loading>
      )}
    </DetailModal>
  )
}
