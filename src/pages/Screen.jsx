import {useState,useEffect,useMemo,useRef} from 'react'
import Icon,{ CAT_ICON } from '../components/Icon'
import ScreenCampus,{loadTone} from '../components/ScreenCampus'
import ScreenFloors from '../components/ScreenFloors'
import CameraView from '../components/CameraView'
import {monitoringWall} from '../data/footage'
import {floorReadings} from '../components/FloorOverview'
import {alertStage} from '../components/AlertStatus'
import Chart from '../components/Chart'
import {BUILDINGS,BUILDING_BY_ID,getFloorPlan,PARK_NAME,environmentReading} from '../data/park'
import {screenAssets,safetyEvent,eventSite} from '../data/screen'
import {dayProfile,minuteText} from '../data/energy'
import {accessAt,CHARGERS,spaceName} from '../data/access'
import {kpis,bld,devStatus,useStore,useTick,fmtTime,go,ui,activeEvents,SIM_DATE,toast} from '../store'
import './Screen.css'

const tabs=[['all','Layers','综合态势'],['energy','Zap','能源流向'],['safety','ShieldCheck','安防消防'],['parking','CircleParking','智慧停车'],['device','Thermometer','设备环境']]
const modes=[['campus','Box','园区全景'],['layers','Layers3','楼层分解'],['inside','Scan','室内剖视']]
const fmt=(v,d=0)=>v.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})
const loadData=dayProfile().values,yesterday=dayProfile(1).values
const tmin=t=>+t.slice(0,2)*60+ +t.slice(3,5)
const eventTone=e=>e.step>=4?'#65e5c4':({紧急:'#ff7881',重要:'#ffbb67',一般:'#62b8fd'}[e.level]||'#9cc9d1')
function Section({title,extra,kind='',children}){
  return <section className={'sc-box '+kind}>
    <header><h3>{title}</h3>{extra}</header>{children}
  </section>
}
function Header({params,sec}){
  const [fs,setFs]=useState(!!document.fullscreenElement)
  useEffect(()=>{
    const sync=()=>setFs(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange',sync)
    return ()=>document.removeEventListener('fullscreenchange',sync)
  },[])
  async function full(){
    try{if(fs)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
    catch{toast('浏览器暂未允许全屏，请按 F11 全屏查看','info')}
  }
  return <div className="sc-head">
    <div className="sc-date"><Icon name="Clock3" size={17}/><strong>{fmtTime(sec)}</strong><span>{SIM_DATE.replaceAll('-','.')}</span></div>
    <div className="sc-title"><h1>数智园区运行驾驶舱</h1></div>
    <div className="sc-actions">
      <button onClick={()=>go('#/'+(params.length?params.map(encodeURIComponent).join('/'):'home'))}><Icon name="PanelsTopLeft"/>返回平台</button>
      <button title="演示场景" aria-label="演示场景" onClick={()=>ui.emit('openPicker')}><Icon name="Presentation"/></button>
      <button title={fs?'退出全屏':'全屏'} aria-label={fs?'退出全屏':'全屏'} onClick={full}><Icon name={fs?'Minimize2':'Maximize'}/></button>
    </div>
  </div>
}
function Trend({now,hours,setHours,cursor,onTime}){
  const option=useMemo(()=>{
    const start=Math.max(0,now-hours*60)
    const series=(name,data,color,dashed)=>({
      type:'line',name,data:data.slice(start,now+1),symbol:'none',lineStyle:{color,width:dashed?1.6:2.3,type:dashed?'dashed':'solid'},itemStyle:{color},
      areaStyle:dashed?undefined:{color:{type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:'#18d9b684'},{offset:1,color:'#12d3a904'}]}},
      markLine:!dashed&&cursor!=null?{symbol:'none',label:{show:false},lineStyle:{color:'#ffd079'},data:[{xAxis:minuteText(cursor)}]}:undefined,
    })
    const textSize=Math.max(10,Math.min(15,window.innerWidth/128))
    return {animation:false,grid:{left:5,right:Math.ceil(textSize*1.6),top:14,bottom:6,containLabel:true},
      tooltip:{trigger:'axis',confine:true,backgroundColor:'#092938',borderColor:'#236279',textStyle:{color:'#d4fafb',fontSize:12},valueFormatter:v=>v+' kW'},
      xAxis:{type:'category',data:Array.from({length:now-start+1},(_,i)=>minuteText(i+start)),axisTick:{show:false},boundaryGap:false,axisLine:{lineStyle:{color:'#214051'}},axisLabel:{showMaxLabel:true,hideOverlap:true,interval:Math.max(1,(now-start)/4-1),color:'#95b5c5',fontSize:textSize}},
      yAxis:{type:'value',scale:true,splitNumber:3,axisLabel:{color:'#8babbd',fontSize:textSize},splitLine:{lineStyle:{color:'#204253',type:'dashed'}}},
      series:[series('昨日同期',yesterday,'#7399c6',true),series('今日负荷',loadData,'#4bf1cb',false)]}
  },[now,hours,cursor])
  return <Section title="负荷趋势" extra={<button className="sc-inline" onClick={()=>setHours(hours===4?8:4)} title="切换近4或8小时"><Icon name="Clock4" size={14}/>近 {hours} 小时<Icon name="ChevronsUpDown" size={12}/></button>}>
    <div className="sc-chart-top"><b>{loadData[cursor??now].toFixed(1)} kW</b><span>昨日同期</span></div>
    <div className="sc-chart"><Chart option={option} onClick={params=>params.name&&onTime(tmin(params.name))}/></div>
  </Section>
}
function Overview({k,act,assets}){
  const source=assets.readings.map(r=>r.location+' '+(r.kw==null?'暂无读数':r.kw+' kW')).join('，')
  return <Section title="运行总览" kind="sc-overview" extra={<button className="sc-inline sc-aqua" onClick={()=>ui.emit('openAI','生成今日园区运行日报')}><Icon name="Sparkles" size={14}/>运行简报</button>}>
    <div className="sc-kpis">
      {[
        ['Zap','实时负荷',fmt(k.load,1),'kW','energy'],
        ['Server','设备在线率',k.online,'%','ops','接入 '+fmt(k.devices)+' 台，离线 '+k.offline+' 台'],
        ['Sun','光伏发电功率',assets.solar==null?'—':fmt(assets.solar,1),'kW','ops/PV-01',source],
        ['BellRing','待处理告警',act.length,'条','events'],
      ].map(([icon,n,v,u,page,title])=>
        <button key={n} title={title} onClick={()=>go('#/'+page)}><span><Icon name={icon} size={15}/>{n}</span><div><b>{v}</b> {u}</div></button>)}
    </div>
    <div className="sc-summary"><span>今日用电 <b>{fmt(k.kwh,1)}</b> kWh</span><span>碳排 <b>{k.carbon.toFixed(2)}</b> t</span></div>
  </Section>
}
function Ranking({stats,selected,onPick,cursor}){
  const items=BUILDINGS.map(b=>({...b,...stats[b.id]})).sort((a,b)=>b.kw-a.kw)
  return <Section title={cursor==null?'楼栋用电负荷':minuteText(cursor)+' 楼栋负荷'} extra={<button className="sc-inline" onClick={()=>go('#/energy')}>能源管理<Icon name="ChevronRight" size={13}/></button>}>
    <div className="sc-ranks">{items.map((b,i)=><button key={b.id} className={selected===b.id?'picked':''} onClick={()=>onPick(b.id)}>
      <span>{b.short==='办公楼'?b.name:b.short}</span><div><i style={{width:Math.max(b.kw/items[0].kw*100,1)+'%',background:loadTone(b.kw)}}/></div>
      <b>{b.kw.toFixed(1)} <small>kW</small></b></button>)}</div>
  </Section>
}
function BuildingSummary({b,floor,s,info,onFloor,onPick,openRoom,onMode,layer,assets,current}){
  const plan=useMemo(()=>getFloorPlan(b.id,floor),[b,floor])
  const warnings=activeEvents(s).filter(e=>e.step<4&&e.loc?.b===b.id&&e.loc?.f===floor)
  const sensor=plan.devices.find(d=>d.type==='env'&&devStatus(d.id,d.status,s)!=='offline')
  const reading=sensor&&environmentReading(sensor.id,['alarm','warn','fault'].includes(devStatus(sensor.id,sensor.status,s)))
  const site=assets.byLocation[b.id]
  const off=plan.devices.filter(d=>devStatus(d.id,d.status,s)==='offline'||warnings.some(e=>e.loc.dev===d.id&&e.title.includes('离线'))).length
  const v=floorReadings(b,info)[floor-1]
  return <Section title={<>{b.name}<em>·</em>{floor}F</>} kind="sc-floorbox" extra={<label className="sc-choose" title="切换楼栋"><Icon name="Building2" size={17}/><Icon name="ChevronDown" size={13}/><select value={b.id} aria-label="切换楼栋" onChange={e=>onPick(e.target.value)}>{BUILDINGS.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}>
    <div className="sc-floorbuttons" style={{'--cols':Math.min(6,b.floors)}}>
      {Array.from({length:b.floors},(_,i)=><button key={i} aria-pressed={floor===i+1} onClick={()=>onFloor(i+1)}>{i+1}F</button>)}
    </div>
    {layer==='safety'?<div className="sc-floor-kpis">
      <span>视频点位<b>{plan.devices.filter(d=>d.type==='cam').length} <small>个</small></b></span>
      <span>消防探测<b>{plan.devices.filter(d=>d.type==='smoke').length} <small>个</small></b></span>
      <span>门禁点位<b>{plan.devices.filter(d=>d.type==='door').length} <small>个</small></b></span>
      <span>告警状态<b>{current?alertStage(current):'正常'}</b></span>
    </div>:layer==='device'?<div className="sc-floor-kpis">
      <span title={sensor?.name}>环境温度<b>{reading?reading.temperature+' ℃':'—'}</b></span>
      <span title={sensor?.name}>相对湿度<b>{reading?reading.humidity+' %':'—'}</b></span>
      <span>楼栋在线率<b>{site.total?(100*(site.total-site.offline)/site.total).toFixed(1)+'%':'—'}</b></span>
      <span>离线设备<b>{site.offline} <small>台</small></b></span>
    </div>:<div className="sc-floor-kpis">
      <span>本层用电<b>{v.kwh} <small>kWh</small></b></span><span>本层负荷<b>{v.kw} <small>kW</small></b></span>
      <span>在线点位<b>{plan.devices.length-off} / {plan.devices.length}</b></span><span>待处理告警<b>{warnings.length} <small>条</small></b></span>
    </div>}
    <div className="sc-floor-actions"><button onClick={()=>openRoom()}><Icon name="Cpu"/>设备 {plan.devices.length}</button><button onClick={()=>onMode('layers')}><Icon name="Layers3"/>楼层分解</button><button onClick={()=>onMode('inside')}><Icon name="Scan"/>剖视</button></div>
  </Section>
}
function ParkingRisk({event}){
  return <Section title="停车场 · 安防消防" extra={<button className="sc-inline" onClick={()=>go('#/security')}>智慧安防<Icon name="ChevronRight" size={14}/></button>}>
    {event?<div className="sc-risk-info">
      <div><strong>{event.title}</strong><span>{alertStage(event)}</span></div>
      <div><Icon name="MapPin" size={15}/>{event.place}</div>
      <div>发现时间<b>{event.time}</b></div>
      <div>关联点位<b>{event.loc?.dev||'—'}</b></div>
    </div>:<div className="sc-empty">停车场暂无安防消防告警</div>}
  </Section>
}
function Parking({s,sec,k,zone:active,setZone}){
  const {occ}=accessAt(s.access?.extras||[],sec)
  return <Section title="停车场分区" extra={<button className="sc-inline" onClick={()=>go('#/access')}>通行管理<Icon name="ChevronRight" size={14}/></button>}>
    <div className="sc-parking"><strong>{k.free} <small>空余车位 / {occ.length}</small></strong>
      {['A','B','C'].map((zone,i)=>{
        const part=occ.slice(i*160,(i+1)*160),used=part.filter(Boolean).length
        return <button key={zone} aria-pressed={active===i} onClick={()=>setZone(active===i?null:i)}>{zone} 区 <meter min={0} max={part.length} value={used}/>空余 {part.length-used}<Icon name="ChevronRight" size={15}/></button>
      })}</div>
  </Section>
}
function ParkingMap({zone,setZone,s,sec}){
  const {occ}=accessAt(s.access?.extras||[],sec)
  const [spot,setSpot]=useState(null)
  const places=occ.slice(zone*160,(zone+1)*160)
  return <div className="sc-lot">
    <header><Icon name="CircleParking"/><b>{['A 区 · 充电车位 01–32','B 区 · 访客优先','C 区 · 员工长期停车'][zone]}</b>
      <button onClick={()=>setZone(null)}><Icon name="X" size={15}/>关闭</button>
    </header>
    <div className="sc-lot-nav">{['A','B','C'].map((n,i)=><button key={n} aria-pressed={i===zone} onClick={()=>setZone(i)}>{n} 区</button>)}
      <span>空余 {places.filter(v=>!v).length} / 160</span>
    </div>
    <div className="sc-spaces">{places.map((car,j)=>{
      const i=zone*160+j, label=spaceName(i)+' · '+(car?'已占用':'空闲')+(i<CHARGERS?' · 充电车位':'')
      return <button key={i} title={label} aria-label={label} aria-pressed={i===spot} onClick={()=>setSpot(i)} className={car?'occupied':''}>{j+1}</button>
    })}</div>
    <footer><span>空闲</span><span>已占用</span>
      <b>{spot==null?'选择车位查看状态':spaceName(spot)+(spot<CHARGERS?' · 充电车位':'')+(occ[spot]?' · 已占用':' · 空闲')}</b></footer>
  </div>
}
function Events({act,current,onLocate,safety}){
  return <Section title={<>{safety?'安防消防告警':'实时告警'}<small>{act.length}</small></>} extra={<button className="sc-inline" onClick={()=>go('#/events')}>全部<Icon name="ChevronRight" size={14}/></button>}>
    <div className="sc-alerts">{act.map(e=><button key={e.id} className={current?.id===e.id?'on':''} onClick={()=>onLocate(e)} style={{'--tone':eventTone(e)}}>
      <i><Icon name={e.icon||CAT_ICON[e.cat]||'Bell'} size={18}/></i>
      <div><b>{e.title}</b><span>{e.place} · {e.time}</span>
        {safety&&act.length<4&&e.metric&&<span className="sc-evidence">{e.metric.label} {e.metric.value}</span>}
      </div><small>{alertStage(e)}</small></button>)}
      {!act.length&&<div className="sc-empty">当前没有待处理告警</div>}</div>
  </Section>
}
function Scene({event,locate,selected,floor,room}){
  const id=event?.loc?.b
  const source={PK:'lane',B2:'gate',B1:'current',P1:'room'}[id]
  const cam=monitoringWall.find(c=>c.scene===source)
  const building=BUILDING_BY_ID[selected]
  return <Section title="场景联动" extra={event&&<button className="sc-inline sc-aqua" onClick={()=>locate(event)}><Icon name="Crosshair" size={14}/>定位</button>}>
    <div className="sc-scene">
      <div className="sc-thumb">{cam?<CameraView key={cam.id} cam={cam} preview/>:<div className="sc-thumbnail-icon"><Icon name={event?.icon|| (building?'Building2':'CircleParking')}/></div>}</div>
      {event?<div className="sc-scene-text"><b>{event.title}</b><span>{event.loc?.dev||event.id}</span><button onClick={()=>go('#/events/'+event.id)}>查看处置<Icon name="ArrowUpRight" size={13}/></button></div>:
        <div className="sc-scene-text"><b>{building?building.name+' · '+floor+'F':'停车场'}</b><span>暂无待处理告警</span>
          <button onClick={()=>building?room():go('#/access')}>{building?'查看本层设备':'查看通行记录'}<Icon name="ArrowUpRight" size={13}/></button>
        </div>}
    </div>
  </Section>
}
function Playback({minute,hours,cursor,setCursor,playing,setPlaying,events,locate}){
  const start=Math.max(0,minute-hours*60)
  const rail=useRef(null)
  const [px,setPx]=useState(0),[group,setGroup]=useState(null)
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{setPx(entry.contentRect.width);setGroup(null)})
    observer.observe(rail.current)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if(!group)return
    const close=e=>{if(e.key==='Escape'||(e.type==='pointerdown'&&!e.target.closest?.('.sc-time-list,.sc-time-dot')))setGroup(null)}
    document.addEventListener('pointerdown',close)
    document.addEventListener('keydown',close)
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)}
  },[group])
  const clusters=[]
  for(const ev of events){
    const m=tmin(ev.time)
    if(m<start||m>minute)continue
    const pos=(m-start)/(minute-start||1), prev=clusters.at(-1)
    if(prev&&Math.abs(prev.pos-pos)*px<18)prev.items.push(ev)
    else clusters.push({pos,items:[ev]})
  }
  function jump(e){setGroup(null);locate(e);setCursor(tmin(e.time));setPlaying(false)}
  return <div className="sc-playback">
    <button title={playing?'暂停回放':'播放负荷变化'} aria-label={playing?'暂停回放':'播放负荷变化'} onClick={()=>{if(!playing&&cursor==null)setCursor(start);setPlaying(!playing)}}><Icon name={playing?'Pause':'Play'} size={16} fill="currentColor"/></button>
    <div className="sc-play-time"><b>{minuteText(cursor??minute)}</b><small>负荷回放</small></div>
    <div ref={rail} className="sc-scrub" style={{'--progress':((cursor??minute)-start)*100/(minute-start||1)+'%'}}>
      <div className="sc-range"><i/></div>
      <input type="range" aria-label="负荷回放时间" min={start} max={minute} value={cursor??minute} onChange={e=>{setPlaying(false);const t=Number(e.target.value);setCursor(t===minute?null:t)}}/>
      <div className="sc-axis">{[0,1,2,3,4].map(i=><span key={i}>{minuteText(Math.floor(start+(minute-start)*i/4))}</span>)}</div>
      {clusters.map(({pos,items})=>{
        const e=items[0], many=items.length>1
        return <button key={e.id} className="sc-time-dot" title={items.map(a=>a.title+' · '+a.time).join('\n')} aria-label={many?'查看相邻的 '+items.length+' 条告警':'定位 '+e.title} onClick={()=>many?setGroup(group===e.id?null:e.id):jump(e)} style={{left:pos*100+'%',color:eventTone(e)}}>
          {many?<span>{items.length}</span>:<Icon name="Diamond" size={11} fill="currentColor"/>}
        </button>
      })}
      {group&&<div className="sc-time-list">{clusters.find(c=>c.items[0].id===group)?.items.map(e=>
        <button key={e.id} onClick={()=>jump(e)}><time style={{color:eventTone(e)}}>{e.time}</time>{e.title}</button>)}</div>}
    </div>
    <button className={'sc-live '+(cursor==null?'now':'')} onClick={()=>{setCursor(null);setPlaying(false)}}><Icon name="Radio" size={15}/>{cursor==null?'当前':'回到当前'}</button>
  </div>
}
function Legend({layer,k,cursor,events,chargeFree}){
  if(layer==='energy')return <div className="sc-legend">
    {[[0,'< 150 kW'],[150,'150 – 299.9 kW'],[300,'≥ 300 kW']].map(([n,t])=><span key={n}><i style={{background:loadTone(n)}}/>{t}</span>)}
    <span>{cursor!=null?minuteText(cursor)+' 负荷回放':'配电路径示意'}</span></div>
  if(layer==='all')return <div className="sc-legend">
    <span><i style={{background:'#54f4ce'}}/>运行正常</span><span><i style={{background:'#ffd078'}}/>存在告警</span>
    <span><i style={{background:'#ff8585'}}/>优先处理</span><span>今日已闭环 {k.closed} 条</span>
  </div>
  const line={
    safety:['涉及区域 '+new Set(events.map(eventSite)).size+' 处','待处理 '+events.filter(e=>e.step<4).length+' 条','待复核或归档 '+events.filter(e=>e.step>=4).length+' 条'],
    parking:['已停 '+k.parked+' 辆','空余 '+k.free+' 位','充电车位空余 '+chargeFree+' / '+CHARGERS],
    device:['接入设备 '+fmt(k.devices)+' 台','离线 '+k.offline+' 台','在线率 '+k.online+'%']}[layer]
  return <div className="sc-legend">{line.map(t=><span key={t}>{t}</span>)}</div>
}
export default function Screen({params}){
  const fromTwin=params[0]==='twin'&&BUILDING_BY_ID[params[1]]
  const s=useStore(), sec=useTick(1000)
  const [layer,setLayer]=useState('energy'), [mode,setMode]=useState('campus')
  const [selected,setSelected]=useState(fromTwin?params[1]:'B1')
  const [floor,selectFloor]=useState(fromTwin?Math.min(fromTwin.floors,Math.max(1,Number(params[2])||1)):3)
  const [expanded,setExpanded]=useState(false)
  const [hours,setHours]=useState(4), [cursor,setCursor]=useState(null), [playing,setPlaying]=useState(false)
  const [eid,setEid]=useState(null),[zone,setZone]=useState(null)
  const k=kpis(s,sec)
  const assets=useMemo(()=>screenAssets(s),[s.events,s.devices,s.maintenanceOrders])
  const chargeFree=layer==='parking'?accessAt(s.access?.extras||[],sec).occ.slice(0,CHARGERS).filter(x=>!x).length:null
  const at=(cursor??k.minute)*60
  const stats=useMemo(()=>Object.fromEntries(BUILDINGS.map(b=>[b.id,bld(b.id,s,at)])),[s,at])
  const act=activeEvents(s).sort((a,b)=>b.time.localeCompare(a.time))
  const events=layer==='safety'?act.filter(safetyEvent):act
  const b=BUILDING_BY_ID[selected]||BUILDINGS[0]
  const floorNo=Math.min(floor,b.floors)
  const nearby=events.filter(e=>eventSite(e)===selected && (selected==='PK'||!e.loc?.f||e.loc.f===floorNo))
  const current=nearby.find(e=>e.id===eid)||nearby[0]
  function stopHistory(){setPlaying(false);setCursor(null)}
  function pick(id,f){
    setSelected(id);setZone(id==='PK'&&layer==='parking'?1:null)
    const local=events.filter(e=>eventSite(e)===id)
    const ev=local.find(e=>e.step<4&&e.level==='紧急')||local.find(e=>e.step<4)||local[0]
    selectFloor(f||ev?.loc.f||1)
    if(ev)setEid(ev.id)
    if(id==='PK'){setMode('campus');if(layer!=='safety')setLayer('parking');stopHistory()}
    else if(layer==='parking')setLayer('energy')
  }
  function chooseLayer(l){
    setZone(null);setExpanded(false);setLayer(l);setMode('campus');stopHistory()
    if(l==='parking'){setSelected('PK');selectFloor(1)}
    else if(l==='safety'&&act.some(safetyEvent)){
      const risk=act.find(e=>safetyEvent(e)&&e.step<4)||act.find(safetyEvent)
      setSelected(eventSite(risk));selectFloor(risk.loc?.f||1);setEid(risk.id)
    }
    else if(selected==='PK'){setSelected('B1');selectFloor(3)}
  }
  function locate(e){
    setZone(null);stopHistory();setMode('campus');setExpanded(false);setEid(e.id)
    if(BUILDING_BY_ID[eventSite(e)]||eventSite(e)==='PK'){
      setSelected(eventSite(e));selectFloor(e.loc.f||1)
      if(layer==='parking'&&e.loc.b!=='PK')setLayer(safetyEvent(e)?'safety':'all')
    }
  }
  function switchMode(view){
    setZone(null)
    if(selected==='PK'&&view!=='campus'){setSelected('B1');selectFloor(3);setLayer('energy')}
    setExpanded(false);setMode(view)
    if(view!=='campus')stopHistory()
  }
  function showFloor(n){selectFloor(n);if(mode==='campus')setMode('layers');stopHistory()}
  function room(id){go('#/twin/'+b.id+'/'+floorNo+(id?'/'+id:''))}
  useEffect(()=>{
    if(!playing)return
    const t=setInterval(()=>setCursor(p=>(p??k.minute)+Math.max(1,Math.round(hours/2))>=k.minute?null:p+Math.max(1,Math.round(hours/2))),170)
    return ()=>clearInterval(t)
  },[playing,k.minute,hours])
  useEffect(()=>{if(cursor==null)setPlaying(false)},[cursor])
  useEffect(()=>{
    const onKey=e=>{if(e.key==='Escape'){setZone(null);setExpanded(false)}}
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  },[])
  function playTime(t){chooseLayer('energy');setCursor(t===k.minute?null:t)}
  return <div className="sc-shell">
    <Header params={params} sec={sec}/>
    <div className="sc-grid">
      <aside className="sc-side sc-left">
        <Overview k={k} act={act} assets={assets}/>
        <Trend now={k.minute} hours={hours} setHours={v=>{stopHistory();setHours(v)}} cursor={cursor} onTime={playTime}/>
        <Ranking stats={stats} selected={selected} onPick={pick} cursor={cursor}/>
      </aside>
      <main className={'sc-stage'+(expanded?' sc-expanded':'')}>
        <div className="sc-tabs">{tabs.map(([id,ic,n])=><button key={id} aria-pressed={layer===id} onClick={()=>chooseLayer(id)}><Icon name={ic}/>{n}</button>)}</div>
        <div className="sc-space">
          {layer==='parking'&&zone!=null?<ParkingMap key={zone} {...{zone,setZone,s,sec}}/>:mode==='campus'?<ScreenCampus {...{layer,stats,k,events,assets,selected,expanded,setExpanded}} onPick={pick}/>:
            <ScreenFloors building={b} floor={floorNo} mode={mode} s={s} sec={sec} onFloor={showFloor} onRoom={room}/>}
        </div>
        {mode==='campus'&&<Legend {...{layer,k,cursor,events,chargeFree}}/>}
        <div className="sc-modes">{modes.map(([id,ic,n])=><button key={id} onClick={()=>switchMode(id)} aria-pressed={id===mode}><Icon name={ic}/>{n}</button>)}</div>
        {layer==='energy'&&mode==='campus'?<Playback minute={k.minute} {...{hours,cursor,setCursor,playing,setPlaying,locate}} events={act}/>:
        <div className="sc-context">
          <Icon name="MapPin"/>{PARK_NAME}<span>/</span>{mode==='campus'?tabs.find(t=>t[0]===layer)[2]:b.name+' · '+floorNo+'F'}
          <button onClick={()=>mode==='campus'?go('#/'+({all:'home',parking:'access',safety:'security',device:'ops'}[layer]||'twin')):room()}>{mode==='campus'?'进入管理':'查看本层设备'}<Icon name="ArrowUpRight" size={15}/></button>
        </div>}
      </main>
      <aside className="sc-side sc-right">
        {selected==='PK'&&layer==='safety'?<ParkingRisk event={current}/>:
          selected==='PK'?<Parking {...{s,sec,k,zone}} setZone={i=>{stopHistory();setLayer('parking');setZone(i)}}/>:
          <BuildingSummary {...{b,s,layer,assets,current}} floor={floorNo} info={stats[b.id]} onFloor={showFloor} onPick={pick} onMode={switchMode} openRoom={room}/>}
        <Events act={events} current={current} onLocate={locate} safety={layer==='safety'}/>
        <Scene event={current} locate={locate} selected={selected} floor={floorNo} room={room}/>
      </aside>
    </div>
  </div>
}
