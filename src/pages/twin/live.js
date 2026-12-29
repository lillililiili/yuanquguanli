import { useEffect, useRef, useState } from 'react'
import { usePolling } from '../../components/base'
import { subscribe } from '../../api/push'
import { can, useSession } from '../../session'

/** 实时数据：每 30 秒取一次，设备或事件有变化马上取。失败就显示出错，不留旧数 */
export function useLive(loader) {
  const [state, setState] = useState({ data: null, error: null })
  const { permissions } = useSession()
  const seeEvents = can(permissions, 'event:view')
  const gone = useRef(false)
  const turn = useRef(0)
  const load = () => {
    const mine = ++turn.current
    const mineStill = () => !gone.current && mine === turn.current
    return loader().then((data) => mineStill() && setState({ data, error: null }), (error) => mineStill() && setState({ data: null, error }))
  }
  const run = useRef(load)
  run.current = load
  usePolling(load, 30_000)
  useEffect(() => {
    gone.current = false
    let timer
    // 几条推送连着来，只取一次
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => document.hidden || run.current(), 800)
    }
    const stops = ['device', ...(seeEvents ? ['event'] : [])].map((t) => subscribe(t, later, later))
    return () => {
      gone.current = true
      clearTimeout(timer)
      stops.forEach((stop) => stop())
    }
  }, [seeEvents])
  return { ...state, reload: load }
}
