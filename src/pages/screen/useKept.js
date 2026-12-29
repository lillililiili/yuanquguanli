import { useCallback, useEffect, useRef, useState } from 'react'
import { usePolling } from '../../components/base'

/** 定时取一块数据。大屏没人守着：取失败时留着上一次的数，下一次照常取。key 变了先清空，再取新的 */
export function useKept(loader, ms, key = '') {
  const [state, setState] = useState({ key, data: null, error: null, at: null })
  const turn = useRef(0)
  const run = useRef(loader)
  run.current = loader
  const reload = useCallback(async () => {
    const mine = ++turn.current
    const set = (next) => mine === turn.current && setState((old) => ({ ...(old.key === key ? old : { data: null, at: null }), key, ...next }))
    try {
      set({ data: await run.current(), error: null, at: Date.now() })
    } catch (error) {
      set({ error })
    }
  }, [key])
  usePolling(reload, ms)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else reload()
  }, [reload])
  const mine = state.key === key ? state : { data: null, error: null, at: null }
  return { ...mine, reload }
}
