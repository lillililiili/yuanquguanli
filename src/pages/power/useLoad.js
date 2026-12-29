import { useCallback, useEffect, useRef, useState } from 'react'

/** 取一块数据。deps 变了重新取；慢的旧结果不会盖掉新的；取失败就显示出错，不留旧数 */
export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null })
  const turn = useRef(0)
  const load = useRef(loader)
  load.current = loader
  const reload = useCallback(() => {
    const mine = ++turn.current
    return load.current().then(
      (data) => mine === turn.current && setState({ data, error: null }),
      (error) => mine === turn.current && setState({ data: null, error }),
    )
  }, [])
  useEffect(() => {
    setState({ data: null, error: null })
    reload()
    return () => {
      turn.current++
    }
  }, deps)
  return { ...state, reload }
}
