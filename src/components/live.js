import { useCallback, useEffect, useRef, useState } from 'react'
import { subscribe } from '../api/push'
import { usePolling } from './base'

/**
 * 会变的数据：每隔 ms 取一次，收到推送 1 秒后提前取，断线重连后补取，页面在后台时不取。
 * 取失败就显示出错，不留旧数；慢的旧结果不会盖掉新的；deps 变了清空重取。
 * const { data, error, reload } = useLive(loader, { ms, topics: 'event device', deps })
 */
export function useLive(loader, { ms = 60_000, topics = '', deps = [] } = {}) {
  const [state, setState] = useState({ data: null, error: null })
  const turn = useRef(0)
  const first = useRef(true)
  const run = useRef(loader)
  run.current = loader
  const reload = useCallback(() => {
    const mine = ++turn.current
    return run.current().then(
      (data) => mine === turn.current && setState({ data, error: null }),
      (error) => mine === turn.current && setState({ data: null, error }),
    )
  }, [])
  usePolling(reload, ms) // 打开时的第一次也由它取
  useEffect(() => {
    if (!first.current) {
      setState({ data: null, error: null })
      reload()
    }
    first.current = false
  }, deps)
  useEffect(() => {
    let timer = null
    // 几条推送连着来，1 秒最多取一次
    const soon = () => {
      timer ??= setTimeout(() => {
        timer = null
        if (!document.hidden) reload()
      }, 1000)
    }
    const stops = topics.split(' ').filter(Boolean).map((t) => subscribe(t, soon, soon))
    return () => {
      clearTimeout(timer)
      stops.forEach((stop) => stop())
    }
  }, [topics])
  useEffect(() => () => {
    turn.current++ // 离开后回来的结果不要
  }, [])
  return { ...state, reload }
}
