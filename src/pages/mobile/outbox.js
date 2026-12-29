// 待上传的操作。先存进手机（IndexedDB），传上去后立刻删掉。
// 断网、刷新、关掉页面都不丢；同一步重发时内容和编号不变，后端只记一次。
import { useCallback, useEffect, useRef, useState } from 'react'
import { uploadFile } from '../../api/file'
import { LOGIN_EXPIRED, newKeeper } from '../../api/request'
import { getOrder, stepOrder } from '../../api/work'

const NAME = 'park-outbox'
const RETRY_MS = 15_000
const BUSY = 40904

let opened
function database() {
  opened ||= new Promise((resolve, reject) => {
    const q = indexedDB.open(NAME, 1)
    q.onupgradeneeded = () => q.result.createObjectStore('steps', { keyPath: 'id', autoIncrement: true })
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  })
  opened.catch(() => { opened = undefined })
  return opened
}
async function run(mode, act) {
  const db = await database()
  return new Promise((resolve, reject) => {
    const t = db.transaction('steps', mode)
    const q = act(t.objectStore('steps'))
    t.oncomplete = () => resolve(q.result)
    t.onerror = t.onabort = () => reject(t.error)
  })
}
const store = {
  all: async (userId) => (await run('readonly', (s) => s.getAll())).filter((x) => x.userId === userId),
  save: (item) => run('readwrite', (s) => s.put(item)),
  drop: (id) => run('readwrite', (s) => s.delete(id)),
}

// 没连上、对方出错、正在处理：过会儿再试。其他是后端明确不收，要人看一下
const canWait = (e) => e.http === 0 || e.http >= 500 || e.code === BUSY || e.code === LOGIN_EXPIRED

async function send(item) {
  for (const p of item.photos) {
    if (p.fileId) continue
    p.fileId = (await uploadFile(new File([p.blob], p.name, { type: p.blob.type }), 'work_order', p.takenAt)).id
    await store.save(item)
  }
  if (!item.body) {
    const { version } = await getOrder(item.orderId)
    item.body = { version, happenedAt: item.happenedAt }
    if (item.action === 'submit') Object.assign(item.body, { result: item.result, fileIds: item.photos.map((p) => p.fileId) })
    await store.save(item)
  }
  return stepOrder(item.orderId, item.action, item.body, item.key)
}

/** 按先后逐条传。同一张工单前一步没成，后面的先不传 */
async function flush(userId, onSent) {
  const stuck = new Set()
  for (const item of await store.all(userId)) {
    if (item.error || stuck.has(item.orderId)) {
      stuck.add(item.orderId)
      continue
    }
    try {
      const order = await send(item)
      await store.drop(item.id)
      onSent(order)
    } catch (e) {
      if (e.http === undefined) throw e
      if (canWait(e)) return
      // 重新提交时按最新的工单重来
      Object.assign(item, { error: e.fields?.fileIds || e.message, body: null, key: newKeeper()(item.id) })
      item.photos.forEach((p) => { p.fileId = null })
      await store.save(item)
      stuck.add(item.orderId)
    }
  }
}
// 开了两个标签页时，同一时间只有一个在传
const alone = (fn) => (navigator.locks ? navigator.locks.request(NAME, fn) : fn())

/** items 是还没传上去的操作。onSent 收到后端返回的最新工单 */
export function useOutbox(userId, onSent) {
  const [items, setItems] = useState([])
  const [sending, setSending] = useState(false)
  const sent = useRef(onSent)
  sent.current = onSent
  const running = useRef(null)

  const refresh = useCallback(async () => setItems(await store.all(userId)), [userId])
  const sync = useCallback(() => {
    const again = async () => {
      setSending(true)
      try {
        await alone(() => flush(userId, (order) => sent.current(order)))
        await refresh()
      } catch (e) {
        console.warn('手机里的内容这次没传成，过会儿再试', e)
      }
      setSending(false)
    }
    running.current = (running.current || Promise.resolve()).then(again)
    return running.current
  }, [userId, refresh])

  useEffect(() => {
    refresh().then(sync, () => {}) // 浏览器不让存时没有可传的，做操作时会提示
    addEventListener('online', sync)
    return () => removeEventListener('online', sync)
  }, [refresh, sync])
  const waiting = items.some((x) => !x.error)
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => document.hidden || sync(), RETRY_MS)
    return () => clearInterval(t)
  }, [waiting, sync])

  return {
    items,
    sending,
    /** 存好才返回，存不下会抛错 */
    add: async (step) => {
      await store.save({ photos: [], ...step, userId, key: newKeeper()(step), happenedAt: new Date().toISOString() })
      await refresh()
      return sync()
    },
    retry: async (item) => {
      await store.save({ ...item, error: null })
      await sync()
    },
    /** 不传了。同一张工单后面的步骤也一起去掉 */
    drop: async (item) => {
      for (const x of items) if (x.orderId === item.orderId && x.id >= item.id) await store.drop(x.id)
      await refresh()
    },
  }
}

const AFTER = {
  accept: { status: 'PROCESSING', statusText: '处理中', allowedActions: ['ARRIVE'] },
  arrive: { allowedActions: ['SUBMIT'] },
  submit: { allowedActions: [] },
}
/** 把还没传上去的操作先算上，断网时也能接着往下做 */
export const withPending = (order, items) =>
  items.filter((x) => x.orderId === order.id)
    .reduce((o, x) => ({ ...o, ...AFTER[x.action], result: x.result || o.result }), order)
