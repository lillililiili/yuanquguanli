// 通行页几个文件共用的小东西
import { useCallback, useEffect, useRef, useState } from 'react'
import { ErrorBox, Loading } from '../../components/base'
import { dateTime } from '../../format'

const TONE = {
  PENDING: 'orange', APPROVED: 'blue', ARRIVED: 'green', REJECTED: 'red',
  PASSED: 'green', DENIED: 'red', ALARM: 'orange',
}
export const Tag = ({ code, text }) => <span className={'tag ' + (TONE[code] || 'gray')}>{text}</span>

/** 车牌存的时候不带点，显示时加上。例 鲁A·12345 */
export const plate = (v) => (v ? v.slice(0, 2) + '·' + v.slice(2) : '—')

export const today = () => dateTime(new Date()).slice(0, 10)
/** 北京时间的一天，或一天里的某个小时 */
export function range(date, hour) {
  if (!date) return {}
  const start = Date.parse(`${date}T${String(hour || 0).padStart(2, '0')}:00:00+08:00`)
  if (Number.isNaN(start)) return {}
  const span = hour === undefined || hour === '' ? 86_400_000 : 3_600_000
  return { startAt: new Date(start).toISOString(), endAt: new Date(start + span).toISOString() }
}
export const hhmm = (v) => dateTime(v).slice(11, 16)
/** 通行的对象：车看车牌，人看姓名 */
export const who = (r) => (r.subjectType === 'VEHICLE' ? plate(r.plateNo) : r.name || '未识别人员')

/** 取一份数据。deps 变了重新取，取的时候旧的先留着，不闪 */
export function useData(loader, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const [turn, setTurn] = useState(0)
  const load = useRef(loader)
  load.current = loader
  useEffect(() => {
    const abort = new AbortController()
    setState((s) => ({ ...s, loading: true }))
    load.current(abort.signal).then(
      (data) => abort.signal.aborted || setState({ data, error: null, loading: false }),
      (error) => abort.signal.aborted || setState({ data: null, error, loading: false }),
    )
    return () => abort.abort()
  }, [...deps, turn])
  return { ...state, reload: useCallback(() => setTurn((n) => n + 1), []) }
}

/** 出错显示重试，第一次加载转圈，有数据才画 children */
export function Loaded({ from, children }) {
  if (from.error) return <ErrorBox error={from.error} onRetry={from.reload} />
  if (!from.data) return <Loading on style={{ minHeight: 100 }} />
  return children(from.data)
}
