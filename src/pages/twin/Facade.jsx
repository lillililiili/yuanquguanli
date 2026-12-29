import { useLayoutEffect, useRef, useState } from 'react'
import Focus, { buildingFrame, hasFootprint } from './Focus'
import Icon from '../../components/Icon'
import { PHOTO, SIGN } from '../../components/parkImage'
import { buildingIcon } from './look'

/** 航拍图上圈出这栋楼，旁边列出楼层。图上没标过的楼只列楼层 */
export default function Facade({ building: b, onOpen }) {
  const box = useRef(null)
  const [size, setSize] = useState([0, 0])
  useLayoutEffect(() => {
    const seen = new ResizeObserver(([e]) => setSize([e.contentRect.width, e.contentRect.height]))
    seen.observe(box.current)
    return () => seen.disconnect()
  }, [])
  const frame = hasFootprint(b.code) ? buildingFrame(b.code, ...size) : null
  return (
    <div className="park-facade" ref={box}>
      {frame && (
        <>
          <img src={PHOTO.src} alt={b.name + '在园区航拍图中的位置'} className="park-img" draggable={false}
            style={{ width: PHOTO.width * frame.scale, height: PHOTO.height * frame.scale, left: frame.tx, top: frame.ty }} />
          <span className="park-sign" aria-hidden="true"
            style={{ width: SIGN.width * frame.scale, height: SIGN.height * frame.scale, left: frame.tx + SIGN.left * frame.scale, top: frame.ty + SIGN.top * frame.scale }} />
          <Focus building={{ id: b.code, name: b.name }} frame={frame} icon={buildingIcon(b)} />
        </>
      )}
      <div className={'park-levels' + (frame?.hasRightMenu ? ' on-right' : '')}>
        {b.floors.map((f) => (
          <button key={f.id} className={f.openEventCount ? 'flagged' : ''} onClick={() => onOpen(f.id)}>
            <b>{f.name}</b>
            <span>{f.openEventCount ? <><Icon name="TriangleAlert" size={14} />{f.openEventCount} 条告警</> : `${f.deviceCount} 台设备`}</span>
            {f.offlineCount > 0 && <small>{f.offlineCount} 台离线</small>}
            <Icon name="ChevronRight" size={15} />
          </button>
        ))}
      </div>
    </div>
  )
}
