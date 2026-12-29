import { useId, useMemo, useState } from 'react'
import { getFloorPlan, DEVICE_TYPES } from '../data/park'
import { activeEvents, devStatus, bld } from '../store'
import { floorReadings } from './FloorOverview'
import Icon from './Icon'
import './ScreenFloors.css'

const fmt = v => v.toFixed(1)
const abnormal = d => d.event || ['alarm', 'offline', 'warn', 'fault'].includes(d.st)
function floorData(building, floor, s) {
  const plan = getFloorPlan(building.id, floor)
  const events = activeEvents(s).filter(e => e.loc?.b === building.id && +e.loc.f === floor && e.step < 4)
  const devices = plan.devices.map(d => {
    const event = events.find(e => e.loc.dev === d.id || e.relDevs?.includes(d.id))
    const st = event?.id === 'EV-1214-027' ? 'offline' : devStatus(d.id, d.status, s)
    return { ...d, st, event }
  })
  return { ...plan, floor, events, devices }
}

// The same floor plan coordinates drive the projected decks, room boundaries and equipment positions.
function Decks({ building, plans, readings, floor, onFloor }) {
  const id = useId().replace(/:/g, '')
  const count = plans.length
  const depth = count < 4 ? .32 : count < 7 ? .225 : .15
  const step = Math.min(116, (445 - depth * 520) / Math.max(1, count - 1))
  const gap = count > 1 ? 30 : 0
  const slab = Math.min(32,step*.6)
  const lift = n => (n - 1) * step + (n >= floor && floor > 1 ? gap : 0) + (n > floor ? gap : 0)
  const base = (612 + lift(count) + 70 - depth*520 - slab) / 2
  const rise = depth * 520
  return <svg className="sf-stack" viewBox="0 0 960 620" role="group" aria-label={building.name+'楼层分解'}>
    <defs>
      <pattern id={id+'grid'} width="45" height="45" patternUnits="userSpaceOnUse">
        <path d="M45 0H0V45" fill="none" stroke="currentColor" strokeOpacity=".28" strokeWidth="1.6"/>
      </pattern>
      <linearGradient id={id+'glass'} x1="0" x2=".7" y1="0" y2="1">
        <stop stopColor="#277088" stopOpacity=".86"/><stop offset="1" stopColor="#09263d" stopOpacity=".92"/>
      </linearGradient>
      <linearGradient id={id+'glassOn'} x1="0" x2=".9" y1="0" y2=".4">
        <stop stopColor="#86653b"/><stop offset=".55" stopColor="#684820"/><stop offset="1" stopColor="#312f26"/>
      </linearGradient>
    </defs>
    {[0,1,2].map(k=><rect key={k} transform={`matrix(.42 -.07 .26 ${depth} 85 ${base+slab+6+k*6})`} x="-55" y="-44" width="1110" height="608" rx="10"
      fill={k ? 'none' : '#123b50'} stroke="#39e9eb" strokeWidth={k ? 2 : 4} strokeOpacity={1-k*.3} />)}
    {plans.map(({floor:n,rooms,devices,events})=>{
      const sel = n===floor
      const y = base-lift(n), x = sel ? 32 : 85
      const edge = rise-70
      const labelY = y + edge + slab/2
      return <g className={'sf-deck'+(sel?' is-selected':'')} key={n} role="button" tabIndex="0"
        aria-pressed={sel} aria-label={n+'F '+fmt(readings[n-1].kw)+' kW'}
        onClick={()=>onFloor(n)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onFloor(n)}}}>
        <g transform={`translate(${x} ${y})`} className="sf-body">
          <g transform={`matrix(1 ${rise/135.2} 0 1 0 0)`}>
            <rect width="135.2" height={slab} fill={sel?'#715226':'#10344c'} stroke="currentColor"/>
            {Array.from({length:9},(_,i)=><rect key={i} x={i*15+1.7} y="3" width="11.5" height={slab-6} fill="currentColor" fillOpacity={.14+.11*(i%3)}/>)}
          </g>
          <g transform={`matrix(1 -0.166667 0 1 135.2 ${rise})`}>
            <rect width="420" height={slab} fill={sel?'#876234':'#18425a'} stroke="currentColor"/>
            {Array.from({length:28},(_,i)=><rect key={i} x={i*15+1.7} y="3" width="11.5" height={slab-6} fill="currentColor" fillOpacity={.12+.1*((i*13+n*7)%5)} />)}
            <path d={`M0 ${slab-2}H420`} stroke="currentColor" strokeOpacity=".65" strokeWidth="2"/>
          </g>
          <g transform={`matrix(.42 -.07 .26 ${depth} 0 0)`}>
            <rect width="1000" height="520" fill={`url(#${id}${sel?'glassOn':'glass'})`} stroke="currentColor" strokeWidth="5"/>
            <rect width="1000" height="520" fill={`url(#${id}grid)`}/>
            {rooms.map(r=><rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.h} stroke="currentColor" strokeWidth="4" strokeOpacity=".76" fill="currentColor" fillOpacity=".10"/>)}
            {devices.map(d=><circle key={d.id} cx={d.x} cy={d.y} r={abnormal(d)?14:5} opacity={abnormal(d)||sel?1:.5} fill={abnormal(d)?'#ff8068':'currentColor'}/>)}
          </g>
        </g>
        <path d={`M${x+555.2} ${labelY}H705`} stroke="currentColor" strokeOpacity=".65" strokeDasharray={sel?'none':'4 4'}/>
        <circle cx={x+555.2} cy={labelY} r={sel?4:2} fill="currentColor"/>
        <g transform={`translate(705 ${labelY})`}>
          <rect x="0" y="-15" rx="4" width="175" height="30" stroke="currentColor" strokeOpacity={sel?1:.28} fill={sel?'#4e4027':'#0a2437'}/>
          <text x="14" y="6" fill="currentColor" fontWeight="700" fontSize="19">{n}F</text>
          <text x="161" y="6" textAnchor="end" fill="currentColor" fontSize="17">{fmt(readings[n-1].kw)} kW</text>
          {events.length>0 && <circle cx="189" cy="0" r="5" fill="#ff796a"><title>{events.map(e=>e.title).join(' / ')}</title></circle>}
        </g>
      </g>
    })}
  </svg>
}

function Interior({plan,onRoom}) {
  const [selected,setSelected]=useState('')
  const shared = plan.devices.filter(d=>!plan.rooms.some(r=>r.label.startsWith(d.room)))
  const rooms=plan.rooms.map(r=>({...r, items:plan.devices.filter(d=>r.label.startsWith(d.room))}))
  if(shared.length) rooms.push({id:'shared',name:'公共走廊及出入口',x:20,y:plan.corridorY,w:960,h:plan.corridorH,items:shared})
  const focus = rooms.find(r=>r.id===selected)||rooms.find(r=>r.items.some(abnormal))||rooms[0]
  return <div className="sf-inside">
    <div className="sf-plan">
      {rooms.map(r=>{
        const common=r.id==='shared'
        const hot=r.items.filter(abnormal).length
        return <button type="button" key={r.id} aria-pressed={r.id===focus.id}
          className={'sf-room'+(common?' sf-passage':'')+(hot?' sf-risk':'')}
          style={{left:r.x/10+'%',top:r.y/5.2+'%',width:r.w/10+'%',height:r.h/5.2+'%'}}
          onClick={()=>setSelected(r.id)}>
          {r.no && <b>{r.no}</b>}
          <span>{r.no?r.name:r.label||r.name}</span>
          <small>{r.items.length} 台{hot?' · '+hot+' 异常':''}</small>
        </button>
      })}
    </div>
    <div className="sf-choices">
      <div className="sf-hint"><strong>{focus.label||focus.name}</strong><span>选择设备查看详情</span></div>
      <div className="sf-device-list">
        {focus.items.map(d=>{
          const label = d.st==='offline'?'离线':d.st==='fault'?'故障':d.event?.relDevs?.includes(d.id)?'关联':abnormal(d)?'告警':'正常'
          return <button type="button" key={d.id} className={'sf-device'+(abnormal(d)?' sf-risk':'')} onClick={()=>onRoom(d.id)} title={d.name+' · '+label}>
            <Icon name={DEVICE_TYPES[d.type].icon} size={16}/>{d.name.replace(/^\d+\s+/,'')}<small>{label}</small>
          </button>
        })}
      </div>
    </div>
  </div>
}

export default function ScreenFloors({building,floor,mode,onFloor,s,sec,onRoom}) {
  const plans=useMemo(()=>Array.from({length:building.floors},(_,i)=>floorData(building,i+1,s)),[s,building])
  const readings=floorReadings(building,bld(building.id,s,sec))
  const f=Math.min(building.floors,Math.max(1,+floor||1))
  const plan=plans[f-1]
  return <section className="sf-shell">
    <div className="sf-title">
      <Icon name={mode==='layers'?'Layers':'Scan'} size={17}/>
      <strong>{building.name} · {f}F</strong>
      <span>{plan.devices.length} 台设备</span>
      <span>{fmt(readings[f-1].kw)} kW</span>
      {plan.events.length>0 && <strong className="sf-count">{plan.events.length} 条告警</strong>}
    </div>
    {mode==='layers'?<Decks {...{building,plans,readings,onFloor}} floor={f}/>:<Interior key={building.id+f} {...{plan,onRoom}}/>}
  </section>
}
