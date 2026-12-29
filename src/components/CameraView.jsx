import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { CAMERAS } from '../data/park'
import { activeEvents, go, useStore } from '../store'
import { footage } from '../data/footage'
import DetectionLayer, { paintBoxes } from './DetectionLayer'
import './CameraControls.css'
export { parkCredits } from '../data/footage'

// 普通构建直接读取资源路径。单文件版复用 Blob URL，避免重复创建大段内联媒体。
const inlineUrls = new Map()
function videoUrl(scene) {
  const {src: source,still,key} = footage(scene)
  if (still) return source
  scene = key
  if (!source?.startsWith('data:')) return source
  if (!inlineUrls.has(scene)) {
    const encoded = source.slice(source.indexOf(',') + 1)
    const bytes = Uint8Array.fromBase64
      ? Uint8Array.fromBase64(encoded)
      : Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
    inlineUrls.set(scene, URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })))
  }
  return inlineUrls.get(scene)
}

export function parkCamForDevice(device) {
  const { id, name } = device
  const match = CAMERAS.find((camera) => camera.id === id)
  if (match) return match
  let scene = device.scene || 'corridor'
  if (id.startsWith('P1-')) scene = 'room'
  else if (id.startsWith('E1-')) scene = 'battery'
  else if (id.startsWith('B1-F1-')) scene = 'lobby'
  else if (id.startsWith('B2-F1-')) scene = 'door'
  return { id, name, scene }
}

export function ParkFloorVideo({ b, floor, roomId }) {
  const floorViews = {
    'E1-1': { name: '储能站 · 电池柜', id: 'E1-CAM', scene: 'battery' },
    'B3-4': roomId === 'B3-402'
      ? { name: '实验楼 402 电气实验室 · 直流电源测试台', id: 'CAM-B3-LAB', scene: 'lab' }
      : CAMERAS.find((camera) => camera.id === 'CAM-B3-41'),
    'B1-1': CAMERAS.find((camera) => camera.scene === 'lobby'),
    'B2-1': CAMERAS.find((camera) => camera.scene === 'door'),
    'B5-1': CAMERAS.find((camera) => camera.scene === 'kitchen'),
    'P1-1': CAMERAS.find((camera) => camera.scene === 'room'),
  }
  const cam = floorViews[`${b.id}-${floor}`] || {
    name: `${b.name} ${floor}F 走廊`,
    id: `${b.id}-F${floor}-CAM1`,
    scene: 'corridor',
  }
  return (
    <section className="card park-floor-video">
      <div className="card-h">
        <h3>点位影像</h3>
        <span className="sub">{footage(cam.scene).reference ? "同类目标参考 · 点击放大" : "点击放大"}</span>
      </div>
      <div className="card-b">
        <CameraView cam={cam} preview />
      </div>
    </section>
  )
}

export default function CameraView({
  cam,
  alert = false,
  label,
  preview = false,
  night = false,
  enhance = false,
  height = '100%',
  style,
  large = false,
  onPreview,
  videoRef,
  view = initialView,
  boxes = true,
}) {
  const localRef = useRef(null)
  const video = videoRef || localRef
  const [opened, setOpened] = useState(false)
  const [failed, setFailed] = useState(false)
  const source = videoUrl(cam.scene)
  const { still, credit, reference } = footage(cam.scene)
  useLayoutEffect(() => {
    if (!video.current) return
    const { top, right, bottom, left } = cropFor(view)
    video.current.style.objectViewBox =
      view.zoom === 1 ? '' : `inset(${top * 100}% ${right * 100}% ${bottom * 100}% ${left * 100}%)`
  }, [view, cam.scene, video])

  useEffect(() => {
    const element = video.current
    setFailed(false)
    if (!element || !source || still) return
    let visible = true
    let userPaused = false
    const sync = () => {
      if (!visible || document.hidden) element.pause()
      else if (!userPaused)
        element.play().catch(() => {
          // 浏览器可能要求用户手动播放，放大后保留原生播放控件。
        })
    }
    // 同屏多路录像可能出现临时网络错误。只重载出错的点位，切换或卸载时取消。
    let attempts = 0
    let retryTimer
    const onFailure = () => {
      if (retryTimer != null) return
      if (attempts >= 2 || !/^https?:/.test(element.src)) {
        setFailed(true)
        return
      }
      attempts += 1
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined
        if (video.current !== element || !element.error) return
        element.load()
        sync()
      }, attempts === 1 ? 650 : 1800)
    }
    const onPause = () => {
      if (large && visible && !document.hidden && !element.error) userPaused = true
    }
    const onPlaying = () => {
      setFailed(false)
      userPaused = false
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    observer.observe(element)
    element.addEventListener('error', onFailure)
    if (element.error) onFailure()
    element.addEventListener('playing', onPlaying)
    element.addEventListener('pause', onPause)
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
      window.clearTimeout(retryTimer)
      element.removeEventListener('error', onFailure)
      element.removeEventListener('playing', onPlaying)
      element.removeEventListener('pause', onPause)
      element.pause()
    }
  }, [source, video, large, still])

  const open = () => (onPreview ? onPreview(cam) : setOpened(true))
  const classes = ['park-feed', large && 'feed-large', preview && 'feed-link'].filter(Boolean).join(' ')
  return (
    <>
      <div className={classes} style={{ height, ...style }} onClick={preview ? open : undefined}>
        {source && still && (
          <img className="feed-still" ref={video} key={cam.scene} src={source} data-scene={cam.scene}
            alt={credit[0] + ' · 巡检抓拍'} onError={()=>setFailed(true)} />
        )}
        {source && !still && (
          <video data-scene={cam.scene} disablePictureInPicture controlsList="nofullscreen noremoteplayback"

            key={cam.scene}
            ref={video}
            src={source}
            autoPlay
            playsInline
            loop
            muted
            controls={large}
            aria-label={cam.name + ' · 录像回放'}
            style={{
              filter: night
                ? enhance
                  ? 'contrast(1.06) brightness(1.04)'
                  : 'contrast(.67) brightness(.55)'
                : undefined,
            }}
          />
        )}
        {source && boxes && !failed && <DetectionLayer mediaRef={video} scene={cam.scene} large={large} view={view} />}
        {!large && (
          <>
            <div className="feed-top">
              <span>{still ? '巡检抓拍' : '固定机位'}</span>
              <span>{cam.id}</span>
            </div>
            <div className="feed-bottom">
              <span>{reference ? '参考 · ' + credit[0] : label || cam.name}</span>
              {alert ? (
                <span className="tag red" style={{ background: '#d83f47', color: '#fff', flexShrink: 0 }}>
                  点位告警
                </span>
              ) : (
                preview && <Icon name="Maximize" size={15} />
              )}
            </div>
          </>
        )}
        {(!source || failed) && (
          <div className="feed-error" role="status">
            {source ? '影像加载失败，请检查网络或文件后重新打开。' : '该点位暂无影像'}
          </div>
        )}
        {preview && (
          <button
            type="button"
            title={still ? '查看巡检抓拍' : '放大查看录像'}
            aria-label={'放大视频 · ' + cam.name}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              border: 0,
              background: 'transparent',
              outlineOffset: -3,
            }}
          />
        )}
      </div>
      {opened && <ParkPlayer cam={cam} close={() => setOpened(false)} />}
    </>
  )
}

const initialView = { zoom: 1, x: 0, y: 0 }
const directions = [
  ['向上平移', 'ChevronUp', 0, -1],
  ['向左平移', 'ChevronLeft', -1, 0],
  ['向右平移', 'ChevronRight', 1, 0],
  ['向下平移', 'ChevronDown', 0, 1],
]

// 按原视频的比例裁取局部画面，保留播放器原生控制条的位置。
function cropFor({ zoom, x, y }) {
  const margin = (1 - 1 / zoom) / 2
  return { top: margin * (1 + y), right: margin * (1 - x), bottom: margin * (1 - y), left: margin * (1 + x) }
}

function CameraControls({ view, setView, collapse }) {
  const { zoom, x, y } = view
  const limit = (value) => Math.max(-1, Math.min(1, value))
  function pan(dx, dy) {
    setView({ zoom: Math.max(1.5, zoom), x: limit(x + dx / 2), y: limit(y + dy / 2) })
  }
  function changeZoom(next) {
    setView(next === 1 ? initialView : { ...view, zoom: next })
  }
  return (
    <section className="camera-tools camera-ptz" aria-label="回放画面控制">
      <header>
        画面控制
        <button onClick={collapse} aria-label="收起画面控制">
          <Icon name="X" />
        </button>
      </header>
      <div className="camera-directions">
        {directions.map(([name, icon, dx, dy]) => (
          <button
            key={name}
            title={name}
            aria-label={name}
            onClick={() => pan(dx, dy)}
            style={{ gridColumn: 2 + dx, gridRow: 2 + dy }}
            disabled={dx * x + dy * y >= 1}
          >
            <Icon name={icon} size={19} />
          </button>
        ))}
        <button title="复位" aria-label="画面复位" onClick={() => setView(initialView)}>
          <Icon name="Crosshair" size={18} />
        </button>
      </div>
      <div className="camera-zoom">
        <button title="缩小" aria-label="缩小画面" disabled={zoom <= 1} onClick={() => changeZoom(zoom - 0.5)}>
          <Icon name="Minus" />
        </button>
        <output>{zoom.toFixed(1)}×</output>
        <button title="放大" aria-label="放大画面" disabled={zoom >= 3} onClick={() => changeZoom(zoom + 0.5)}>
          <Icon name="Plus" />
        </button>
      </div>
      <small>仅调整回放画面</small>
    </section>
  )
}

// 预置视角只对当前录像裁切，不向设备发送指令。
export const videoPresets = [
  { ...initialView, name: '全景' },
  { zoom: 1.6, x: -1, y: 0, name: '左侧' },
  { zoom: 1.6, x: 0, y: 0, name: '中心' },
  { zoom: 1.6, x: 1, y: 0, name: '右侧' },
]

// 对抓拍画面直接计算亮度和亮度标准差，不对人物、行为或身份下结论。
export function captureFrame(element, view = initialView) {
  const w=element.videoWidth || element.naturalWidth
  const h=element.videoHeight || element.naturalHeight
  const frame = document.createElement('canvas')
  const { left, top } = cropFor(view)
  frame.width = Math.round(w / view.zoom)
  frame.height = Math.round(h / view.zoom)
  const ctx = frame.getContext('2d')
  ctx.drawImage(
    element,
    left * w,
    top * h,
    frame.width,
    frame.height,
    0,
    0,
    frame.width,
    frame.height,
  )
  const pixels = ctx.getImageData(0, 0, frame.width, frame.height).data
  let sum = 0,
    sum2 = 0
  const count = pixels.length / 4
  for (let i = 0; i < pixels.length; i += 4) {
    const v = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114
    sum += v
    sum2 += v * v
  }
  const avg = sum / count
  if (element.parentElement?.querySelector('.detection-layer')) {
    const { regions,frames,still }=footage(element.dataset.scene)
    const rows=regions || frames?.[Math.min(frames.length-1,Math.round(element.currentTime*15))] || []
    paintBoxes(ctx,rows,frame.width,frame.height,{x:w/1000,y:h/1000},-left*w,-top*h,true,still)
  }
  return {
    image: frame.toDataURL('image/jpeg', 0.93),
    time: element.currentTime?.toFixed(2) ?? '0.00',
    size: `${frame.width} × ${frame.height}`,
    brightness: Math.round(avg),
    contrast: Math.sqrt(Math.max(0, sum2 / count - avg * avg)).toFixed(1),
  }
}

export function ParkPlayer({ cam, close, preset = initialView }) {
  const dialog = useRef(null)
  const video = useRef(null)
  const events = activeEvents(useStore()).filter(e=>e.step<4)
  const event = events.find((item) => item.loc?.cam === cam.id || (cam.scene === 'room' && item.loc?.b === 'P1'))
  const {credit:[kind,author,link],still,reference}=footage(cam.scene)
  const [boxes,setBoxes]=useState(true)
  const [notice, setNotice] = useState('')
  const [panel, setPanel] = useState(null)
  const [view, setView] = useState(preset)
  const [snapshot, setSnapshot] = useState(null)
  const canCrop = CSS.supports('object-view-box: inset(10%)')
  const collapse = () => setPanel(null)

  useLayoutEffect(() => {
    const el = video.current
    const seek = () => {
      if (cam.startAt) el.currentTime = Math.min(cam.startAt, el.duration - 0.1)
    }
    if (el?.readyState >= 1) seek()
    else el?.addEventListener('loadedmetadata', seek, { once: true })
    const player = dialog.current
    player.showModal()
    return () => {
      el?.removeEventListener('loadedmetadata', seek)
      player.close()
    }
  }, [])

  function replay() {
    const element = video.current
    if (!element) return
    setNotice('')
    element.currentTime = 0
    element.play().catch(() => setNotice('请使用画面下方的播放按钮重试。'))
  }

  function capture(analyze = false) {
    const element = video.current
    if (!element || (still ? !element.naturalWidth : element.readyState < 2)) return setNotice('请在画面加载后抓拍。')
    try {
      const data = captureFrame(element, view)
      const { time, image, size } = data
      const filename = `${cam.id}-抓拍-${time}s.jpg`
      if (analyze) {
        setSnapshot({ ...data, filename })
        setPanel('analysis')
        setNotice('')
        return
      }
      const download = document.createElement('a')
      download.href = image
      download.download = filename
      download.click()
      setNotice(still ? '已保存巡检图 · ' + size : `已抓拍第 ${time} 秒 · ${size}`)
    } catch {
      setNotice('当前浏览器无法保存抓拍，请检查是否允许保存图片。')
    }
  }

  return (
    <dialog
      className="park-player"
      ref={dialog}
      aria-label={cam.name + (still ? ' · 巡检抓拍' : ' · 录像回放')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === dialog.current) close()
      }}
    >
      <div className="modal-h">
        <Icon name="Video" color="#008d7c" size={19} />
        {cam.name}
        <span className="muted">
          {cam.id}
          {!reference && cam.algo && '　' + cam.algo.join(' / ')}
          {reference && '　未接入本点位，展示同类目标参考影像'}
        </span>
        <button className="hbtn" aria-label="关闭视频" onClick={close}>
          <Icon name="X" size={20} />
        </button>
      </div>
      <div className="park-cinema">
        <CameraView cam={cam} large videoRef={video} view={view} boxes={boxes} />
        {panel === 'ptz' && <CameraControls view={view} setView={setView} collapse={collapse} />}
        {panel === 'analysis' && snapshot && (
          <section className="camera-tools camera-analysis" aria-label="抓拍详情">
            <header>
              抓拍详情
              <button onClick={collapse} aria-label="收起抓拍详情">
                <Icon name="X" />
              </button>
            </header>
            <img src={snapshot.image} alt="当前录像抓拍画面" />
            <div className="camera-result">
              <b>{snapshot.size} px</b>
              <span>{still ? '巡检图' : `第 ${snapshot.time} 秒`}</span>
            </div>
            <p>平均亮度 {snapshot.brightness} / 255</p>
            <small>亮度标准差 {snapshot.contrast} · 仅分析当前帧</small>
            <div className="camera-result">
              <button onClick={() => capture(true)}>
                <Icon name="RefreshCw" size={14} />
                重新抓拍
              </button>
              <a href={snapshot.image} download={snapshot.filename}>
                <Icon name="Download" size={14} />
                保存此帧
              </a>
            </div>
          </section>
        )}
      </div>
      <div className="park-foot">
        <div>
          <b>{still ? '巡检抓拍 · 人工标注' : '固定机位 · YOLOX 离线检测'}</b>
          <br />
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer">
              {kind} · {author}{!still && ' / Pexels'}
            </a>
          )}
          {still && <> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></>}
          {notice && <div role="status">{notice}</div>}
        </div>
        <button className={'btn box-toggle' + (boxes?' on':'')} aria-pressed={boxes} onClick={()=>setBoxes(!boxes)}>
          <Icon name="Scan" size={14} />{still?'标注框':'识别框'}
        </button>
        {!still && <button className="btn" onClick={replay}>
          <Icon name="RotateCcw" size={14} />
          从头播放
        </button>}
        <button
          className="btn"
          aria-expanded={panel === 'ptz'}
          onClick={() => setPanel(panel === 'ptz' ? null : 'ptz')}
          disabled={!canCrop}
          title={canCrop ? '缩放、平移或还原回放画面' : '当前浏览器不支持局部画面，请使用新版 Edge 或 Chrome'}
        >
          <Icon name="Move" size={14} />
          画面控制{view.zoom > 1 && ' ' + view.zoom + '×'}
        </button>
        <button
          className="btn"
          aria-expanded={panel === 'analysis'}
          onClick={() => (panel === 'analysis' ? collapse() : capture(true))}
        >
          <Icon name="ScanEye" size={14} />
          抓拍详情
        </button>
        <button className="btn" onClick={() => capture()}>
          <Icon name="Camera" size={14} />
          保存抓拍
        </button>
        {event && (
          <button
            className="btn pri"
            onClick={() => {
              close()
              go('#/events/' + event.id)
            }}
          >
            查看点位事件
          </button>
        )}
      </div>
    </dialog>
  )
}
