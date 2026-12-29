// 负荷回放条。times 是这段时间的每个时刻（毫秒），cursor 是正在看的时刻，空表示现在
import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/Icon'
import { dateTime } from '../../format'
import { levelTone } from './sites'

const clock = (t) => dateTime(t).slice(11, 16)

/** 告警在回放条上的位置，挨得太近的并成一个。events 从新到旧 */
export function dotsOf(events, times, width) {
  const dots = []
  const [first, end] = [times[0], times.at(-1)]
  for (const e of [...events].reverse()) {
    const pos = (Date.parse(e.occurredAt) - first) / (end - first)
    if (!(pos >= 0)) continue
    // 负荷要晚 5 到 10 分钟，这中间发生的画在最右边
    const prev = dots.at(-1)
    if (prev && Math.abs(prev.pos - Math.min(1, pos)) * width < 18) prev.items.push(e)
    else dots.push({ pos: Math.min(1, pos), items: [e] })
  }
  return dots
}

export default function Playback({ times, cursor, setCursor, events, onLocate }) {
  const rail = useRef(null)
  const [width, setWidth] = useState(0)
  const [group, setGroup] = useState(null)
  const [playing, setPlaying] = useState(false)
  const last = times.length - 1
  const index = cursor == null ? last : times.indexOf(cursor)
  const to = (i) => setCursor(i >= last ? null : times[i])

  useEffect(() => {
    const seen = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    seen.observe(rail.current)
    return () => seen.disconnect()
  }, [])
  useEffect(() => {
    if (!playing) return
    if (cursor == null) return setPlaying(false)
    const t = setTimeout(() => to(index + 1), 250)
    return () => clearTimeout(t)
  }, [playing, cursor])
  useEffect(() => {
    if (!group) return
    const close = (e) => (e.key === 'Escape' || (e.type === 'pointerdown' && !e.target.closest('.sc-time-list,.sc-time-dot'))) && setGroup(null)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [group])

  if (last < 1) return <div className="sc-playback" ref={rail}>暂无负荷记录</div>
  const dots = dotsOf(events, times, width)
  const jump = (e) => {
    setGroup(null)
    setPlaying(false)
    onLocate(e)
    to(times.findLastIndex((t) => t <= Date.parse(e.occurredAt)))
  }
  const play = () => {
    if (!playing && cursor == null) setCursor(times[0])
    setPlaying(!playing)
  }
  return (
    <div className="sc-playback">
      <button className="sc-play" aria-label={playing ? '暂停回放' : '播放负荷变化'} title={playing ? '暂停回放' : '播放负荷变化'} onClick={play}>
        <Icon name={playing ? 'Pause' : 'Play'} fill="currentColor" />
      </button>
      <div className="sc-play-time"><b>{clock(times[index])}</b><small>负荷回放</small></div>
      <div ref={rail} className="sc-scrub" style={{ '--progress': (index / last) * 100 + '%' }}>
        <div className="sc-range"><i /></div>
        <input type="range" aria-label="负荷回放时间" aria-valuetext={clock(times[index])} min={0} max={last} value={index}
          onChange={(e) => {
            setPlaying(false)
            to(Number(e.target.value))
          }} />
        <div className="sc-axis">{[0, 1, 2, 3, 4].map((i) => <span key={i}>{clock(times[Math.round((last * i) / 4)])}</span>)}</div>
        {dots.map(({ pos, items }) => {
          const e = items[0]
          const many = items.length > 1
          return (
            <button key={e.id} className="sc-time-dot" style={{ left: pos * 100 + '%', color: levelTone(e.level) }}
              title={items.map((x) => `${clock(x.occurredAt)} ${x.title}`).join('\n')}
              aria-label={many ? `这一段的 ${items.length} 条告警` : '定位 ' + e.title}
              onClick={() => (many ? setGroup(group === e.id ? null : e.id) : jump(e))}>
              {many ? <span>{items.length}</span> : <Icon name="Diamond" fill="currentColor" />}
            </button>
          )
        })}
        {group && (
          <div className="sc-time-list">
            {dots.find((d) => d.items[0].id === group)?.items.map((e) => (
              <button key={e.id} onClick={() => jump(e)}><time style={{ color: levelTone(e.level) }}>{clock(e.occurredAt)}</time>{e.title}</button>
            ))}
          </div>
        )}
      </div>
      <button className={'sc-live' + (cursor == null ? ' now' : '')} disabled={cursor == null}
        onClick={() => {
          setPlaying(false)
          setCursor(null)
        }}><Icon name="Radio" />{cursor == null ? '当前' : '回到当前'}</button>
    </div>
  )
}
