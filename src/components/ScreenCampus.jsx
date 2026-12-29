import { useEffect, useRef, useState } from 'react'
import Icon from './Icon'
import { BUILDING_BY_ID } from '../data/park'
import { BATTERY_SOC } from '../data/energy'
import { eventSite, shortAlarm } from '../data/screen'
import { alertStage } from './AlertStatus'
import model from '../assets/grid-campus.jpg'

const width=1587, height=991
// All pins, buildings and energy routes share the artwork's native coordinate system.
// The fourth value offsets the text vertically so it never covers the flow junctions.
const spots={
  B1:[421,158,'Building2',-1], B2:[921,239,'Building2',-1], B3:[1303,317,'FlaskConical',-1],
  B4:[246,514,'GraduationCap',-1], B5:[569,622,'Utensils',1],
  P1:[1351,542,'Zap',-1], E1:[1404,656,'BatteryCharging',1], PK:[1040,628,'CircleParking',1],
}
const routes={
  trunk:[[1348,567],[1265,567],[1239,555],[1184,555]],
  spine:[[1184,555],[854,555],[811,581],[722,581],[681,555]],
  B1:[[681,555],[633,507],[547,507],[493,472],[438,472],[438,413]],
  B2:[[1184,555],[1170,490],[1142,471],[965,471],[965,418]],
  B3:[[1184,555],[1206,490],[1311,490],[1311,442]],
  B4:[[681,555],[619,532],[438,532],[398,564],[324,564]],
  B5:[[681,555],[681,590],[593,590]],
  E1:[[1348,567],[1350,602],[1404,602],[1404,650]],
  PK:[[1184,555],[1199,620],[1111,620]]
}
export const loadTone=v=>v>=300?'#ffcf77':v>=150?'#56ecff':'#50f4bd'
const good='#54f4ce', attention='#ffd078', risk='#ff8585', info='#68dfff'
const anchors=Object.keys(spots)
export function markerData(id,layer,stats,k,events,assets){
  const local=events.filter(e=>eventSite(e)===id)
  const pending=local.filter(e=>e.step<4)
  const primary=pending.find(e=>e.level==='紧急')||pending[0]
  const pk=id==='PK', st=stats[id]
  if(layer==='energy')return pk?['空余 '+k.free+' 位',info]:[st.kw.toFixed(1)+' kW',loadTone(st.kw)]
  if(layer==='parking')return pk?['空余 '+k.free+' 位',info]:['', '#9bbbd0']
  if(layer==='device'){
    const {total,offline,faults}=assets.byLocation[id]
    const warning=pending.find(e=>e.cat==='设备'||e.cat==='环境')
    if(warning)return [shortAlarm(warning),warning.level==='紧急'?risk:attention]
    if(!total)return ['暂无设备','#9bbbd0']
    if(faults&&!local.length)return [faults+' 台告警',attention]
    return ['在线 '+(100*(total-offline)/total).toFixed(1)+'%',offline?attention:good]
  }
  if(layer==='all'&&pk)return ['空余 '+k.free+' 位',info]
  if(primary){
    const count=pending.length+' 条待处理告警'
    const value=pending.length>1||primary.cat==='能源'&&id==='B1'?count:shortAlarm(primary)
    return [value,primary.level==='紧急'?risk:attention]
  }
  if(local.length)return [alertStage(local[0]),info]
  if(layer==='all'&&id==='E1')return ['电池 SOC '+BATTERY_SOC+'%',info]
  return [layer==='safety'?'无活动告警':'运行正常',good]
}

const pipes=Object.entries(routes).map(([id,pts])=>{
  let length=0
  const sections=pts.slice(1).map(([x,y],i)=>{
    const [x0,y0]=pts[i],angle=Math.atan2(y-y0,x-x0),start=length
    length+=Math.hypot(x-x0,y-y0)
    return {x0,y0,angle,start,end:length}
  })
  return {id,pts,length,sections}
})
// The layer is a dynamic data visualization. Positions are measured against the same base image as the labels.
function PowerLines({stats,selected}){
  const ref=useRef()
  useEffect(()=>{
    const canvas=ref.current,ctx=canvas.getContext('2d')
    let raf,last=0
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const base=document.createElement('canvas')
    base.width=width;base.height=height
    const b=base.getContext('2d')
    b.lineJoin='round';b.lineCap='round'
    const color=id=>stats[id]?loadTone(stats[id].kw):'#55ffde'
    for(const {id,pts} of pipes){
      b.beginPath()
      pts.forEach(([x,y],i)=>i?b.lineTo(x,y):b.moveTo(x,y))
      const isOn=id===selected
      for(const [l,alpha,blur] of [[17,.16,16],[9,.55,10],[isOn?6:4,1,5],[1.7,1,1]]){
        b.lineWidth=l;b.globalAlpha=alpha;b.strokeStyle=l===1.7?'#dcfffd':color(id)
        b.shadowColor=color(id);b.shadowBlur=blur;b.stroke()
      }
      const [x,y]=pts.at(-1)
      b.fillStyle=color(id);b.strokeStyle='#dffffd';b.lineWidth=2;b.shadowBlur=12
      b.beginPath();b.arc(x,y,isOn?9:6,0,Math.PI*2);b.fill();b.stroke()
    }
    function frame(t){
      if(!reduced)raf=requestAnimationFrame(frame)
      if(last && t-last<33)return
      last=t;ctx.clearRect(0,0,width,height);ctx.drawImage(base,0,0)
      ctx.lineJoin='round';ctx.lineCap='round'
      for(const {id,sections,length} of pipes){
        const spacing=length/Math.max(1,Math.round(length/115))
        for(let d=(t*.058)%spacing;d<length;d+=spacing){
          const p=sections.find(s=>s.end>d)
          if(!p)continue
          const offset=d-p.start
          ctx.save();ctx.translate(p.x0,p.y0);ctx.rotate(p.angle);ctx.translate(offset,0)
          ctx.shadowBlur=8;ctx.shadowColor=color(id);ctx.lineWidth=4
          ctx.strokeStyle='#f3ffff';ctx.beginPath();ctx.moveTo(-8,-6);ctx.lineTo(1,0);ctx.lineTo(-8,6);ctx.stroke()
          ctx.restore()
        }
      }
    }
    frame(0)
    return ()=>cancelAnimationFrame(raf)
  },[selected,stats])
  return <canvas aria-label="配电房至各楼栋的供电方向" width={width} height={height} ref={ref} />
}

export default function ScreenCampus({layer,stats,k,events,assets,selected,onPick,expanded,setExpanded}){
  const [zoom,setZoom]=useState(1), [pos,setPos]=useState([0,0]), [pins,setPins]=useState(true)
  const drag=useRef(),viewport=useRef()
  function reset(){setZoom(1);setPos([0,0]);setPins(true)}
  useEffect(reset,[layer,expanded])
  useEffect(()=>{setZoom(1);setPos([0,0])},[selected])
  function clamp(x,y,z){
    const el=viewport.current
    const w=el.clientWidth*(z-1)/2,h=el.clientHeight*(z-1)/2
    return [Math.max(-w,Math.min(w,x)),Math.max(-h,Math.min(h,y))]
  }
  function scale(n){
    const z=Math.round(Math.min(2.2,Math.max(1,zoom+n))*100)/100
    setZoom(z)
    setPos(clamp(pos[0],pos[1],z))
  }
  const tools=[
    [expanded?'Minimize':'Maximize',expanded?'退出地图全屏':'地图全屏',()=>setExpanded(!expanded)],
    [pins?'Eye':'EyeOff',pins?'隐藏标签':'显示标签',()=>setPins(!pins)],
    ['Plus','放大园区',()=>scale(.2),zoom>=2.2],['Minus','缩小园区',()=>scale(-.2),zoom<=1],
    ['LocateFixed','复位视角',reset],
  ]
  return <div ref={viewport} className="sc-campus" data-zoom={zoom}
    onPointerDown={e=>{
      if(zoom===1||e.target.closest('button'))return
      drag.current=[e.clientX-pos[0],e.clientY-pos[1]]
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e=>{if(drag.current)setPos(clamp(e.clientX-drag.current[0],e.clientY-drag.current[1],zoom))}}
    onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
    <div className="sc-map-plane" style={{transform:'translate('+pos[0]+'px,'+pos[1]+'px) scale('+zoom+')',cursor:zoom>1?'grab':'default'}}>
      <img draggable="false" src={model} alt="电力园区夜景数字模型" />
      {layer==='energy'&& <PowerLines stats={stats} selected={selected}/>}
      {anchors.map(id=>{
        const [x,y,ic,dir]=spots[id], building=BUILDING_BY_ID[id]
        const [value,tone]=markerData(id,layer,stats,k,events,assets)
        const title=building?.name||'停车场'
        const on=selected===id
        const color=on&&layer==='parking'?'#ffd88a':tone
        return <button key={id} data-target={id} aria-label={title+' '+value} aria-pressed={on} onClick={()=>onPick(id)}
          className={'sc-pin '+(dir>0?'below ':'')+(on?'focus ':'')+(!pins?'no-pin':'')}
          style={{left:x/width*100+'%',top:y/height*100+'%','--accent':color,'--unzoom':1/zoom}}>
          <i/><span className="sc-label"><b><Icon name={ic} size={14}/>{title}</b>{value&&<strong>{value}</strong>}</span>
        </button>
      })}
    </div>
    <div className="sc-compass" title="园区北向"><b>N</b><Icon name="Navigation2" size={29} fill="#54e3ce" /><small>{Math.round(zoom*100)}%</small></div>
    <div className="sc-tools">{tools.map(([ic,n,fn,disabled])=><button key={n} title={n} aria-label={n} disabled={disabled} onClick={fn}><Icon name={ic} size={16}/></button>)}</div>
  </div>
}
