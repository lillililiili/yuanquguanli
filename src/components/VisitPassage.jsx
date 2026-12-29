import { useState } from 'react'
import { Modal } from './common'
import Icon from './Icon'
import { actions, SIM_DATE, toast } from '../store'
import { fmt, spaceName } from '../data/access'
import { passageTypes } from '../data/visits'

export default function VisitPassage({ visitor, facts, mode, onClose, onUpdate, readOnly }) {
  const [correct, setCorrect] = useState(false)
  const [choice, setChoice] = useState('')
  const [point, setPoint] = useState('')
  const [reason, setReason] = useState('')
  const [checked, setChecked] = useState(false)
  const { person, vehicle, access, parking, space, personIn, personOut, carIn, carOut, options } = facts
  const guided = !!mode
  const departure = mode === 'departure'
  const showPerson = departure ? personOut : personIn
  const showCar = departure ? carOut : carIn
  const success = guided && showPerson && (!visitor.car || showCar)
  const headline = success ? (departure ? '访客离园识别成功' : '访客入园识别成功') : '访客通行详情'
  const type = options.includes(choice) ? choice : options[0]
  const gates = passageTypes[type]?.gates || []
  const gate = gates.includes(point) ? point : gates[0]
  const correcting = correct && type
  const records = (guided ? [showPerson, showCar] : [personIn, carIn, personOut, carOut])
    .filter(Boolean).sort((a,b) => a.t - b.t)
  const tiles = [
    ['UserRoundCheck', '人员状态', person],
    ...(visitor.car ? [
      ['Car', '车辆状态', vehicle],
      ['SquareParking', space != null ? spaceName(space) + ' 车位' : '停车位', parking],
    ] : []),
    ['KeyRound', '临时通行权限', access],
  ]
  const submit = () => {
    if (!checked || !reason.trim() || !type) return
    const { row, error } = actions.supplementPassage(visitor.id, { type, gate, plate: visitor.car, checked, reason })
    if (error) return toast(error, 'info')
    onUpdate(row)
    toast(`${visitor.name} · ${type}已补登记`, 'success')
    onClose()
  }
  return (
    <Modal
      title={correcting ? '人工补登记' : headline}
      icon={correcting ? 'ClipboardPenLine' : success ? 'CircleCheck' : 'ScanLine'}
      width="min(600px, 96vw)"
      onClose={onClose}
      foot={guided ? null : correcting ? (
        <>
          <button className="btn" onClick={() => { setCorrect(false); setChecked(false) }}>取消</button>
          <button className="btn pri" disabled={!checked || !reason.trim()} onClick={submit}>确认补登记</button>
        </>
      ) : (
        <>
          {!!type && !readOnly && (
            <button className="btn link visit-exception" onClick={() => setCorrect(true)}>
              <Icon name="CircleAlert" size={15} />识别异常
            </button>
          )}
          <button className="btn" onClick={onClose}>关闭</button>
        </>
      )}
    >
      <div className="visit-pass">
        <div className="vp-head">
          <div>
            <strong>{visitor.name}</strong><span>{visitor.org}</span>
            <div>受访人 {visitor.host} · {visitor.purpose}</div>
          </div>
          {visitor.car && <b className="vp-plate">{visitor.car}</b>}
        </div>
        {!correcting ? (
          <>
            <div className="vp-metrics" role="status">
              {tiles.map(([icon, label, val]) => (
                <div key={label}>
                  <span>{label}</span>
                  <b><Icon name={icon} size={17} />{val}</b>
                </div>
              ))}
            </div>
            {facts.vehicleInside && personOut && (
              <div className="vp-note">人员已离园，车辆仍在场。收到车辆出场记录后再释放车位。</div>
            )}
            {carOut && !personOut && <div className="vp-note">车辆已出场。人员状态以本人的通行记录为准。</div>}
            <div className="vp-sub"><b>{guided ? '自动识别记录' : '本次通行记录'}</b><span>{SIM_DATE}</span></div>
            {!records.length && <div className="vp-empty">等待入口识别，预约时间不会触发入园登记。</div>}
            {records.map(row => (
              <div key={row.k} className="vp-event">
                <span className="num">{fmt(row.t)}</span>
                <b>{row.car ? (row.dir === '入' ? '车辆入场' : '车辆出场') : (row.dir === '入' ? '人员入园' : '人员离园')}</b>
                <span>{row.gate}</span><span>{row.way}</span>
                {row.reason && <small>{row.operator} · {row.reason}</small>}
              </div>
            ))}
          </>
        ) : (
          <div className="vp-form">
            <div className="vp-note">仅补录已实际发生、系统漏记的通行。人员和车辆分别登记。</div>
            <div className="vp-choices">
              <label>通行类型<select value={type} onChange={e => {
                setChoice(e.target.value); setPoint(''); setChecked(false)
              }}>{options.map(name => <option key={name}>{name}</option>)}</select></label>
              <label>出入口<select value={gate} onChange={e => { setPoint(e.target.value); setChecked(false) }}>
                {gates.map(name => <option key={name}>{name}</option>)}
              </select></label>
            </div>
            <label>异常原因<textarea rows={2} value={reason} maxLength={120}
              placeholder="请说明未识别的原因和现场核实情况" onChange={e => setReason(e.target.value)} /></label>
            <label className="vp-check">
              <input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />
              已现场核实{type}，按当前时间补登记
            </label>
          </div>
        )}
      </div>
    </Modal>
  )
}
