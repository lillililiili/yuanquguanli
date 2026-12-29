import { useLayoutEffect, useRef } from 'react'
import { footage } from '../data/footage'

// 归一化坐标单位为原片的千分之一。按播放时刻定位，暂停、拖动和循环均不改变机位。
export function paintBoxes(ctx, list, width, height, scale, dx, dy, large, still) {
  const ratio = large ? Math.max(1,Math.min(1.5,width/820)) : 1
  const fontSize=Math.round((large?13:10)*ratio)
  const stroke=large?2:1.35
  const names=['人员','骑行','车辆']
  const labels=[]
  ctx.font='600 '+fontSize+'px "Microsoft YaHei", sans-serif'
  ctx.lineJoin='round'
  ctx.textBaseline='middle'
  let count=0
  for(const [x,y,w,h,type,score] of list) {
    const ax=dx+x*scale.x, ay=dy+y*scale.y, bw=w*scale.x,bh=h*scale.y
    if(ax+bw*.7<0 || ax+bw*.3>width || ay+bh*.7<0 || ay+bh*.3>height)continue
    const color=still?'#ffcf5a':type===0?'#46ffc4':type===1?'#ffcf5a':'#59dcff'
    const mark=still?type:names[type]+(large?' '+score+'%':'')
    const tw=ctx.measureText(mark).width+8, th=fontSize+6
    const left=Math.max(1,Math.min(width-tw-1,ax-1))
    const top=Math.max(large?3:21,Math.min(height-th-2,still && mark==='电池电流'?ay+2:ay-th-1))
    ctx.strokeStyle='rgba(2,19,32,.75)'
    ctx.lineWidth=stroke+1.8
    ctx.strokeRect(ax,ay,bw,bh)
    ctx.strokeStyle=color
    ctx.lineWidth=stroke
    ctx.strokeRect(ax,ay,bw,bh)
    const d=Math.min(12*ratio,bw*.27,bh*.23)
    ctx.beginPath()
    for(const [l,t,u,v] of [[ax,ay,1,1],[ax+bw,ay,-1,1],[ax,ay+bh,1,-1],[ax+bw,ay+bh,-1,-1]]) {
      ctx.moveTo(l+u*d,t);ctx.lineTo(l,t);ctx.lineTo(l,t+v*d)
    }
    ctx.lineWidth=stroke+1.1
    ctx.stroke()
    if(!labels.some(([l,t,r])=>left<r+3 && left+tw+3>l && Math.abs(top-t)<th+2)) {
      ctx.fillStyle=color
      ctx.fillRect(left,top,tw,th)
      ctx.fillStyle='#062632'
      ctx.fillText(mark,left+4,top+th/2+.5)
      labels.push([left,top,left+tw])
    }
    if(++count>=(large?5:still?4:3))break
  }
}

export default function DetectionLayer({ mediaRef, scene, large, view }) {
  const ref=useRef(null)
  useLayoutEffect(()=>{
    const media=mediaRef.current, canvas=ref.current
    if(!media||!canvas) return
    const { frames,regions,still }=footage(scene)
    const ctx=canvas.getContext('2d')
    let id=0, stopped=false, width=0, height=0, size
    const redraw=(time=0)=>{
      const w=media.videoWidth||media.naturalWidth,h=media.videoHeight||media.naturalHeight
      if(!w||!h||!width||!height)return
      const zoom=CSS.supports('object-view-box: inset(10%)')?view.zoom:1
      const s=(large?Math.min:Math.max)(width/w,height/h)
      const dx=(width-w*s)/2-(zoom-1)*(view.x+1)*w*s/2
      const dy=(height-h*s)/2-(zoom-1)*(view.y+1)*h*s/2
      const scale={x:w*s*zoom/1000,y:h*s*zoom/1000}
      ctx.clearRect(0,0,width,height)
      const rows=regions||frames?.[Math.min(frames.length-1,Math.round(time*15))]||[]
      paintBoxes(ctx,rows,width,height,scale,dx,dy,large,still)
      canvas.dataset.targets=String(rows.length)
    }
    const repaint=()=>redraw(media.currentTime || 0)
    const resize=()=>{
      width=canvas.clientWidth
      height=canvas.clientHeight
      size=Math.min(2,window.devicePixelRatio||1)
      canvas.width=Math.round(width*size);canvas.height=Math.round(height*size)
      ctx.setTransform(size,0,0,size,0,0)
      repaint()
    }
    const tick=(_,meta)=>{
      if(stopped)return
      redraw(meta.mediaTime)
      id=media.requestVideoFrameCallback(tick)
    }
    const observer=new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    if (media.requestVideoFrameCallback) id=media.requestVideoFrameCallback(tick)
    else if(!still) id=setInterval(repaint,65)
    for(const evt of ['load','loadeddata','seeked','pause'])media.addEventListener(evt,repaint)
    return ()=>{
      stopped=true
      if(media.cancelVideoFrameCallback)media.cancelVideoFrameCallback(id)
      else if(!still)clearInterval(id)
      observer.disconnect()
      for(const evt of ['load','loadeddata','seeked','pause'])media.removeEventListener(evt,repaint)
    }
  },[scene,mediaRef,view,large])
  return <canvas className="detection-layer" ref={ref} aria-hidden="true" />
}
