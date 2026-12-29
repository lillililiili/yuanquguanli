// 页头消息铃铛：自己的站内通知
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { Empty, ErrorBox, Loading } from '../../components/base'
import { listNotifications, readNotifications } from '../../api/event'
import { subscribe } from '../../api/push'
import { go, toast } from '../../bus'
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
  const [list, setList] = useState({ items: null, error: null })
  const box = useRef(null)
  const latest = useRef(0)

  const load = useCallback(async () => {
    const mine = ++latest.current
    try {
      const [fresh, all] = await Promise.all([listNotifications({ unread: true, pageSize: 1 }), open ? listNotifications({ pageSize: 20 }) : null])
      if (mine !== latest.current) return
      setUnread(fresh.total)
      if (all) setList({ items: all.items, error: null })
    } catch (error) {
      if (mine === latest.current) setList((l) => ({ ...l, error }))
    }
  }, [open])
  useEffect(() => {
    load()
    const stop = subscribe('notification', load, load)
    return () => {
      latest.current++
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
                {list.items?.map((n) => (
                  <button key={n.id} className={'bell-item' + (n.readAt ? '' : ' new')} onClick={() => visit(n)}>
                    <b>{n.title}</b><span>{n.content}</span><time className="num">{dateTime(n.createdAt).slice(5, 16)}</time>
                  </button>
                ))}
                {list.items && !list.items.length && <Empty text="还没有消息" />}
              </Loading>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
