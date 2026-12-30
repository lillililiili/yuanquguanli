// P14 我的工单：手机和电脑共用
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { Card, Empty, ErrorBox, Loading, Seg, StatusTag } from '../../components/base'
import { getOrder, myCounts, myOrders } from '../../api/work'
import { subscribe } from '../../api/push'
import { go } from '../../bus'
import { dateTime, text } from '../../format'
import { useSession } from '../../session'
import { readAbout } from '../../api/event'
import { LevelTag } from '../events/parts'
import Task from './Task'
import { useOutbox, withPending } from './outbox'
import './mobile.css'

export const meta = { page: 'mobile', tab: 'mine', name: '我的工单', order: 10, need: null }

const SIZE = 20

export default function Mine({ params }) {
  const { user } = useSession()
  const [open, setOpen] = useState(true)
  const [size, setSize] = useState(SIZE)
  const [list, setList] = useState({ items: null, total: 0, error: null })
  const [counts, setCounts] = useState(null)
  const [turn, setTurn] = useState(0) // 工单有变化，打开着的那张也重新取
  const [details, setDetails] = useState({}) // 看过的和没结束的工单都留着，断网时还能看
  const latest = useRef(0)

  const keep = useCallback((o) => setDetails((all) => ({ ...all, [o.id]: o })), [])
  const load = useCallback(async () => {
    const mine = ++latest.current
    myCounts().then((c) => mine === latest.current && setCounts(c), () => {}) // 断网时留着之前的数
    try {
      const d = await myOrders({ open, pageSize: size })
      if (mine !== latest.current) return
      setList({ items: d.items, total: d.total, error: null })
      if (open) await Promise.all(d.items.map((o) => getOrder(o.id).then(keep, () => {})))
    } catch (error) {
      if (mine === latest.current) setList((l) => ({ ...l, error }))
    }
  }, [open, size, keep])
  useEffect(() => {
    load()
    const changed = () => {
      load()
      setTurn((n) => n + 1)
    }
    const stop = subscribe('notification', changed, changed)
    return () => {
      latest.current++
      stop()
    }
  }, [load])
  const outbox = useOutbox(user.id, (order) => {
    keep(order)
    load()
  })
  useEffect(() => {
    if (params[0]) readAbout('work_order', params[0])
  }, [params[0], turn])
  const change = (value) => {
    setOpen(value)
    setSize(SIZE)
    setList({ items: null, total: 0, error: null })
    go('#/mobile')
  }

  const items = list.items || []
  const id = params[0] || items[0]?.id
  return (
    <div className={'page mo-page' + (params[0] ? ' mo-opened' : '')}>
      <Card title="我的工单" className="mo-list" right={<Seg items={[[true, '待处理'], [false, '已结束']]} value={open} onChange={change} />}>
        {counts && (
          <dl className="mo-counts">
            {[['今日任务', counts.todayCount], ['待处理', counts.openCount], ['今日完成', counts.doneToday]].map(([name, n]) => (
              <div key={name}><dd className="num">{n}</dd><dt>{name}</dt></div>
            ))}
          </dl>
        )}
        {list.error && !list.items ? <ErrorBox error={list.error} onRetry={load} /> : (
          <Loading on={!list.items} style={{ minHeight: 120 }}>
            {list.error && <div className="mo-offline" role="status"><Icon name="WifiOff" size={15} />没连上，显示的是之前的内容</div>}
            {items.map((x) => {
              const o = withPending(x, outbox.items)
              const waiting = outbox.items.some((i) => i.orderId === o.id)
              return (
                <button key={o.id} className={'mo-item' + (o.id === id ? ' on' : '')} onClick={() => go('#/mobile/' + o.id)}>
                  <span className="row"><b className="grow">{o.title}</b>{o.levelText && <LevelTag e={o} />}<StatusTag code={o.status} text={o.statusText} /></span>
                  <span className="mo-sub">{text(o.location)}<span className="num">{dateTime(o.createdAt).slice(5, 16)}</span></span>
                  {waiting && <span className="mo-wait">有内容没上传</span>}
                </button>
              )
            })}
            {list.items && !items.length && <Empty text={open ? '没有要处理的工单' : '还没有结束的工单'} />}
            {list.total > items.length && size < 100 && <button className="btn mo-wide" onClick={() => setSize(size + SIZE)}>再看 {SIZE} 条</button>}
          </Loading>
        )}
      </Card>
      <div className="mo-detail">
        {id ? <Task key={id} id={id} turn={turn} order={details[id]} onLoaded={keep} onDropped={load} outbox={outbox} />
          : list.items && <Card title="工单内容" className="mo-blank"><Empty text="没有选中的工单" /></Card>}
      </div>
    </div>
  )
}
