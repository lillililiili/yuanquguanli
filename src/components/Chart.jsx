import { useEffect, useRef } from 'react'
import { BarChart, LineChart, PieChart, SankeyChart } from 'echarts/charts'
import { GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { LegacyGridContainLabel } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'

// 只装用到的图，包小一半。画别的图先在这里加
echarts.use([LineChart, BarChart, PieChart, SankeyChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent, LegacyGridContainLabel, CanvasRenderer])

export default function Chart({ option, style, className, onClick }) {
  const ref = useRef(null)
  const inst = useRef(null)
  useEffect(() => {
    inst.current = echarts.init(ref.current, null, { renderer: 'canvas' })
    let raf = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => inst.current && inst.current.resize()) })
    ro.observe(ref.current)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); inst.current.dispose(); inst.current = null }
  }, [])
  useEffect(() => { inst.current && inst.current.setOption(option, true) }, [option])
  useEffect(() => {
    if (!inst.current || !onClick) return
    inst.current.on('click', onClick)
    return () => inst.current && inst.current.off('click', onClick)
  }, [onClick])
  return <div ref={ref} className={className} style={{ width: '100%', height: '100%', ...style }} />
}

export const C = {
  sg: '#00796e', sg2: '#22a596', sg3: '#5cc2b5', blue: '#4b8df8', orange: '#f5a524', red: '#e5484d', purple: '#8b6cff', gray: '#9aa9a7',
  axis: { axisLine: { lineStyle: { color: '#d9e3e1' } }, axisTick: { show: false }, axisLabel: { color: '#8a9a98', fontSize: 11 }, nameTextStyle: { color: '#8a9a98' }, splitLine: { lineStyle: { color: '#eef3f2' } } },
  tip: { trigger: 'axis', backgroundColor: 'rgba(255,255,255,.97)', borderColor: '#d6e6e3', textStyle: { color: '#1d2b2a', fontSize: 12 }, extraCssText: 'box-shadow:0 6px 18px rgba(0,0,0,.1);border-radius:8px' },
}
export const grad = (c, a = 0.28) => new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: hexA(c, a) }, { offset: 1, color: hexA(c, 0.01) }])
export function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }
