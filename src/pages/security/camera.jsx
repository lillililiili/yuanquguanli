// 摄像机画面：视频墙的一格、放大查看
import { useEffect, useRef, useState } from 'react'
import { getCamera, playCamera, takeSnapshot } from '../../api/security'
import { go, toast } from '../../bus'
import Icon from '../../components/Icon'
import { Modal, useSubmit } from '../../components/base'
import { text } from '../../format'
import { can, useSession } from '../../session'
import { Loaded, useData } from '../access/shared'
import { playLive } from './live'

const RETRY = 10_000

/** 实时画面。断了每 10 秒重连；页面切到后台就停，回来再接 */
export function LiveVideo({ camera }) {
  const video = useRef(null)
  const live = camera.videoStatus === 'LIVE'
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!live) return setNote('')
    let gone = false
    let stop = null
    let timer = null
    const leave = () => {
      clearTimeout(timer)
      stop?.()
      stop = null
    }
    const failed = (reason) => {
      if (gone) return
      leave()
      setNote(reason)
      timer = setTimeout(start, RETRY)
    }
    let turn = 0
    async function start() {
      const mine = ++turn
      if (gone || document.hidden) return
      setNote('正在连接')
      try {
        const p = await playCamera(camera.id)
        if (gone || mine !== turn || document.hidden) return
        stop = playLive(video.current, p.playUrl, failed)
      } catch (e) {
        failed(e.message)
      }
    }
    const onVisible = () => {
      turn++
      leave()
      if (!document.hidden) start()
    }
    start()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      gone = true
      leave()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [camera.id, live])
  return (
    <>
      <video ref={video} muted playsInline autoPlay hidden={!live} aria-label={camera.name + ' 实时画面'} onPlaying={() => setNote('')} />
      {(!live || note) && (
        <div className="sec-note" role="status">
          <Icon name={live ? 'Video' : 'VideoOff'} size={24} />
          {live ? note : camera.videoStatusText}
        </div>
      )}
    </>
  )
}

export function Tile({ camera: c }) {
  return (
    <div className={'sec-feed' + (c.openEventId ? ' alarm' : '')}>
      <LiveVideo camera={c} />
      <div className="sec-top"><span>{c.location}</span><span className="num">{c.assetNo}</span></div>
      <div className="sec-bottom">
        <span>{c.name}</span>
        {c.openEventId && <span className="tag red">告警</span>}
      </div>
      <button type="button" aria-label={'查看 ' + c.name} onClick={() => go('#/security/camera/' + c.id)} />
    </div>
  )
}

export function CameraModal({ id, onClose }) {
  const found = useData((signal) => getCamera(id, signal), [id])
  return (
    <Modal title={found.data?.name || '摄像机'} icon="Video" width="min(1024px, 94vw, calc((100vh - 260px) * 1.777))" onClose={onClose}
      foot={found.data ? <Foot camera={found.data} onClose={onClose} /> : <button className="btn" onClick={onClose}>关闭</button>}>
      <Loaded from={found}>
        {(c) => (
          <>
            <div className="sec-feed big" id="sec-big"><LiveVideo camera={c} /></div>
            <div className="row sec-facts">
              {[['位置', c.location], ['编号', c.assetNo], ['设备', c.displayStatusText], ['识别', c.algorithmNames.join('、')]].map(([k, v]) => (
                <span key={k}><i>{k}</i>{text(v)}</span>
              ))}
            </div>
          </>
        )}
      </Loaded>
    </Modal>
  )
}

function Foot({ camera: c, onClose }) {
  const { permissions } = useSession()
  const [shot, setShot] = useState(null)
  const taking = useSubmit(async () => setShot(await takeSnapshot(c.id)))
  useEffect(() => {
    if (taking.error) toast(taking.error.message, 'alarm')
  }, [taking.error])
  const live = c.videoStatus === 'LIVE'
  return (
    <>
      {shot && <a className="sec-shot" href={shot.url} download={c.name + '.jpg'}><img src={shot.url} alt="抓拍" />保存抓拍</a>}
      <button className="btn" disabled={!live || taking.busy} onClick={taking.submit}><Icon name="Camera" size={14} />{taking.busy ? '抓拍中…' : '抓拍'}</button>
      <button className="btn" disabled={!live} onClick={() => document.getElementById('sec-big').requestFullscreen()}><Icon name="Maximize" size={14} />全屏</button>
      <button className="btn" onClick={() => go('#/security/records?cameraId=' + c.id)}>识别记录</button>
      {c.openEventId && can(permissions, 'event:view') && (
        <button className="btn pri" onClick={() => go('#/events/pending/' + c.openEventId)}>查看事件</button>
      )}
      <button className="btn" onClick={onClose}>关闭</button>
    </>
  )
}
