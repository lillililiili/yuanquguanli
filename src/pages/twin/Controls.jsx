import { useEffect, useRef, useState } from 'react'
import { recentCommands, sendCommand } from '../../api/iot'
import { subscribe } from '../../api/push'
import { newKeeper } from '../../api/request'
import Icon from '../../components/Icon'
import { ErrorBox, Field, Modal, StatusTag, useSubmit } from '../../components/base'
import { dateTime } from '../../format'
import { useLoad } from '../power/useLoad'

const ON = [['POWER_ON', '开启'], ['POWER_OFF', '关闭']]
/** 每类设备能下什么指令，和后端 m03iot 的 CommandType 一致 */
const COMMANDS = { AC: ON, LIGHT: ON, FAN: ON, AHU: ON, PUMP: ON, DOOR: [['OPEN_DOOR', '开门']] }
export const commandsOf = (category) => COMMANDS[category]

const MODES = [['COOL', '制冷'], ['HEAT', '制热'], ['FAN', '送风']]
const SPEEDS = [['LOW', '低速'], ['MID', '中速'], ['HIGH', '高速']]

/** 远程操作。下指令要填原因，结果以设备回执为准 */
export default function Controls({ device: d, points, online, onDone }) {
  const history = useLoad(() => recentCommands(d.id), [d.id])
  const [asking, setAsking] = useState(null)
  const [draft, setDraft] = useState({})
  const reload = useRef(null)
  reload.current = () => {
    history.reload()
    onDone()
  }
  useEffect(() => subscribe('device', (m) => m.type === 'command' && m.data?.deviceId === d.id && reload.current(), () => reload.current()), [d.id])
  const value = (code) => points.find((p) => p.code === code)
  const temp = draft.temp ?? Math.round(value('set_temp_c')?.value ?? 24)
  const light = draft.light ?? Math.round(value('brightness_pct')?.value ?? 0)
  const ask = (command, title, params) => setAsking({ command, title, params })
  const sent = () => {
    setAsking(null)
    setDraft({})
    reload.current()
  }
  const choose = (label, code, command, param, items) => (
    <select className="inp" aria-label={label} disabled={!online} value={value(code)?.text || ''}
      onChange={(e) => ask(command, `${label}改为${items.find(([v]) => v === e.target.value)[1]}`, { [param]: e.target.value })}>
      {!value(code)?.text && <option value="">{label}</option>}
      {items.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
    </select>
  )
  return (
    <section>
      <div className="sec-t"><Icon name="SlidersHorizontal" size={15} />设备操作</div>
      <div className="row tw-controls">
        {commandsOf(d.category).map(([command, name]) => (
          <button key={command} className="btn sm" disabled={!online} onClick={() => ask(command, name)}>{name}</button>
        ))}
        {d.category === 'AC' && (
          <>
            {choose('模式', 'mode', 'SET_MODE', 'mode', MODES)}
            {choose('风速', 'fan_speed', 'SET_FAN', 'speed', SPEEDS)}
            <span className="row">
              <button className="btn sm" aria-label="降低温度" disabled={!online || temp <= 16} onClick={() => setDraft({ temp: temp - 1 })}>−</button>
              <b className="num">{temp}℃</b>
              <button className="btn sm" aria-label="提高温度" disabled={!online || temp >= 30} onClick={() => setDraft({ temp: temp + 1 })}>＋</button>
              <button className="btn sm pri" disabled={!online || draft.temp == null} onClick={() => ask('SET_TEMP', `温度设为 ${temp}℃`, { tempC: temp })}>设定</button>
            </span>
          </>
        )}
        {d.category === 'LIGHT' && (
          <span className="row grow">
            <input type="range" aria-label="亮度" min="0" max="100" value={light} disabled={!online} onChange={(e) => setDraft({ light: Number(e.target.value) })} />
            <b className="num">{light}%</b>
            <button className="btn sm pri" disabled={!online || draft.light == null} onClick={() => ask('SET_BRIGHTNESS', `亮度设为 ${light}%`, { brightnessPct: light })}>设定</button>
          </span>
        )}
      </div>
      {!online && <p className="muted tw-time">设备不在线，不能操作</p>}
      {history.error ? <ErrorBox error={history.error} onRetry={history.reload} /> : history.data?.slice(0, 4).map((c) => (
        <div key={c.commandNo} className="tw-command">
          <span className="num">{dateTime(c.createdAt).slice(5, 16)}</span>
          <span className="grow">{c.commandText}　{c.requestedByName}{c.failReason && <small>{c.failReason}</small>}</span>
          <StatusTag code={c.status} text={c.statusText} />
        </div>
      ))}
      {asking && <Ask device={d} {...asking} onClose={() => setAsking(null)} onSent={sent} />}
    </section>
  )
}

const REASONS = ['现场的人要求', '太热或太冷', '没人用，关掉省电', '到点开关', '检修测试']

function Ask({ device, command, title, params, onClose, onSent }) {
  const [reason, setReason] = useState('')
  const keyFor = useRef(newKeeper()).current
  const { busy, fields, error, submit } = useSubmit(async () => {
    const body = { command, params: params || {}, reason: reason.trim() }
    await sendCommand(device.id, body, keyFor(body))
    onSent()
  })
  return (
    <Modal title={`${device.name}：${title}`} icon="SlidersHorizontal" width={440} onClose={busy ? undefined : onClose}
      foot={
        <>
          <button className="btn" disabled={busy} onClick={onClose}>取消</button>
          <button className="btn pri" disabled={busy} onClick={submit}>{busy ? '下发中…' : '下发'}</button>
        </>
      }>
      <form onSubmit={submit}>
        <Field label="原因" required error={fields.reason || fields.params || fields.command}>
          <input className="inp" autoFocus maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="row tw-reasons">
          {REASONS.map((r) => <button key={r} type="button" className={'tag ' + (reason === r ? 'green' : 'gray')} onClick={() => setReason(r)}>{r}</button>)}
        </div>
      </form>
      {error && <div className="form-error" role="alert">{error.message}</div>}
    </Modal>
  )
}
