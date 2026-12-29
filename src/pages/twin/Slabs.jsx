import { useState } from 'react'
import { levelColor } from './look'

/** 楼层叠起来的示意图，点一层进去 */
export default function Slabs({ building: b, onOpen }) {
  const [hover, setHover] = useState(null)
  const gap = b.floors.length > 8 ? 34 : b.floors.length > 4 ? 46 : 64
  return (
    <svg className="tw-slabs" viewBox={`-330 -40 790 ${b.floors.length * gap + 200}`}>
      {b.floors.map((f, i) => {
        const y = i * gap
        const on = hover === f.id
        const color = levelColor[f.topLevel]
        const last = i === b.floors.length - 1
        return (
          <g key={f.id} role="button" tabIndex={0} aria-label={'查看 ' + f.name}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return
              e.preventDefault()
              onOpen(f.id)
            }}
            onFocus={() => setHover(f.id)} onBlur={() => setHover(null)} onMouseEnter={() => setHover(f.id)} onMouseLeave={() => setHover(null)}
            onClick={() => onOpen(f.id)}>
            {/* 楼板在图上互相盖住，点击区按楼层名等距分开 */}
            <rect x="-220" y={i ? y + 60 - gap / 2 : y} width="660" height={gap + (i ? 0 : 60 - gap / 2) + (last ? 68 - gap / 2 : 0)} fill="transparent" />
            <g pointerEvents="none" transform={on ? 'translate(-8,-6)' : undefined}>
              <polygon points={`0,${y} 220,${y + 60} 0,${y + 120} -220,${y + 60}`} fill={color ? color + '30' : on ? '#c9efe8' : 'rgba(255,255,255,.75)'}
                stroke={color || (on ? '#0a8f80' : '#9cc9c1')} strokeWidth={color || on ? 2 : 1} />
              <polygon points={`-220,${y + 60} 0,${y + 120} 0,${y + 128} -220,${y + 68}`} fill={color ? color + '60' : '#b6d4cf'} />
              <polygon points={`220,${y + 60} 0,${y + 120} 0,${y + 128} 220,${y + 68}`} fill={color ? color + '80' : '#9fc4be'} />
            </g>
            <text x="240" y={y + 66} fontSize="15" fontWeight="700" fill={color || '#00685e'}>{f.name}</text>
            <text x="285" y={y + 66} fontSize="13" fill={color || '#617682'}>{f.openEventCount ? `${f.openEventCount} 条告警` : `${f.deviceCount} 台设备`}</text>
          </g>
        )
      })}
    </svg>
  )
}
