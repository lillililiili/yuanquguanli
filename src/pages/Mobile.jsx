import { useState } from 'react'
import Icon from '../components/Icon'
import { useStore, actions, go, toast, SIM_DATE } from '../store'
import { STAFF, CAMERAS, BUILDING_BY_ID } from '../data/park'
import CameraView from '../components/CameraView'
import { AlertStatus } from '../components/AlertStatus'
import { Card, Empty, Modal } from '../components/common'
import { equipmentOrders, todaySummary } from '../components/WorkOrders'

export default function Mobile({ params }) {
  const s = useStore()
  const current = s.events.find((event) => event.id === params[0])
  const uid = params[0]?.startsWith('u:') ? params[0].slice(2) : current?.assignee
  const who = STAFF.find((person) => person.id === uid) || STAFF[0]
  const { today } = todaySummary(equipmentOrders(s.events, s.maintenanceOrders))
  const tasks = today.filter((order) => order.assignee === who.id)
  const fromMaintenance = !!uid
  const mine = s.events.filter((event) => event.assignee === who.id && (!fromMaintenance || event.cat === '设备'))
  const pending = mine.filter((event) => !event.archived)
  const [selected, setSelected] = useState(null)
  const records = [...mine, ...tasks.filter((order) => order.plan)].sort(
    (a, b) =>
      Number(a.archived || a.finished || false) - Number(b.archived || b.finished || false) ||
      (b.time || b.created?.slice(11)).localeCompare(a.time || a.created?.slice(11)),
  )
  const e = mine.find((event) => event.id === selected) || current || pending[0] || mine[0]
  const underway = pending.length + tasks.filter((order) => order.plan && !order.finished).length
  return (
    <div
      className="page"
      style={{ gridTemplateColumns: 'minmax(310px, 32%) 1fr', alignItems: 'start', maxWidth: 1320, margin: '0 auto' }}
    >
      <div style={{ display: 'grid', gap: 14 }}>
        <Card title="个人工作台" sub={SIM_DATE}>
          <div className="row" style={{ gap: 12 }}>
            <div className="avatar" style={{ background: 'var(--sg-100)' }}>
              {who.name[0]}
            </div>
            <div>
              <b>
                {who.name} · {who.role}
              </b>
              <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                {who.team} · {who.phone}
              </div>
            </div>
          </div>
          <div className="hr" />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            {[
              ['今日任务', records.length],
              ['待处理', underway],
              ['已完成', records.length - underway],
            ].map(([label, n]) => (
              <div key={label} style={{ textAlign: 'center', flex: 1 }}>
                <b className="num" style={{ fontSize: 22 }}>
                  {n}
                </b>
                <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                  {label}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card
          title={fromMaintenance ? '设备工单' : '我的工单'}
          right={
            <button className="btn sm" onClick={() => go('#/ops')}>
              工单中心
            </button>
          }
        >
          {records.map((item) => (
            <button
              key={item.id}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                border: '1px solid var(--line)',
                borderRadius: 8,
                padding: 12,
                marginBottom: 8,
                cursor: 'pointer',
                background: item.id === e?.id ? 'var(--sg-50)' : '#fff',
                color: 'var(--t1)',
              }}
              onClick={() => (item.plan ? go('#/ops/' + item.id) : setSelected(item.id))}
            >
              <span className="row" style={{ gap: 8 }}>
                <b className="grow">{item.title}</b>
                {item.plan ? (
                  <span className={'tag ' + (item.finished ? 'gray' : 'green')}>{item.label}</span>
                ) : <AlertStatus e={item} />}
              </span>
              <span className="muted" style={{ display: 'block', fontSize: 12, marginTop: 6 }}>
                {item.place} · {item.time || item.created?.slice(11)}
              </span>
            </button>
          ))}
          {!records.length && <Empty text="当前无任务" />}
        </Card>
      </div>
      {e ? (
        <Task key={e.id} e={e} />
      ) : (
        <Card title="任务详情">
          <Empty text="请选择工单查看详情" />
        </Card>
      )}
    </div>
  )
}

function Task({ e }) {
  const [view, setView] = useState(null)
  const [feedback, setFeedback] = useState('')
  const [photo, setPhoto] = useState('')
  const [reading, setReading] = useState(false)
  const camera = CAMERAS.find(
    (c) => c.id === (e.loc?.cam || { P1: 'CAM-P1-01', B2: 'CAM-B2-01', B1: 'CAM-B1-11' }[e.loc?.b]),
  )
  const next = { assigned: 'accepted', accepted: 'arrived', arrived: 'done' }[e.mobile]
  const attachment = e.feedbackPhoto || photo
  function selectPhoto(ev) {
    const file = ev.target.files?.[0]
    ev.target.value = ''
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 200 * 1024)
      return toast('请使用不超过 200 KB 的 JPG、PNG 或 WebP 图片', 'info')
    const reader = new FileReader()
    setReading(true)
    const failed = () => {
      setReading(false)
      toast('图片读取失败，请重新选择', 'info')
    }
    reader.onerror = failed
    reader.onload = () => {
      const image = new Image()
      image.onload = () => {
        setPhoto(reader.result)
        setReading(false)
      }
      image.onerror = failed
      image.src = reader.result
    }
    reader.readAsDataURL(file)
  }
  return (
    <div style={{ display: 'grid', gap: 14, minWidth: 0, overflowWrap: 'anywhere' }}>
      <Card title={e.title} sub={e.id} right={<AlertStatus e={e} />}>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <b>{e.place}</b>
          <span className="muted">{e.time} 发现</span>
          <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => go('#/events/' + e.id)}>
            事件详情
          </button>
        </div>
        <div className="row" style={{ marginTop: 14, gap: 8 }}>
          <button
            className="btn"
            onClick={() =>
              go(BUILDING_BY_ID[e.loc?.b] ? '#/twin/' + e.loc.b + '/' + e.loc.f + '/' + e.loc.dev : '#/twin')
            }
          >
            <Icon name="MapPin" />
            {BUILDING_BY_ID[e.loc?.b] ? '定位设备' : '园区地图'}
          </button>
          {camera && (
            <button className="btn" onClick={() => setView('video')}>
              <Icon name="Video" />
              查看影像
            </button>
          )}
          <button className="btn" onClick={() => setView('contacts')}>
            <Icon name="Phone" />
            值班通讯录
          </button>
        </div>
      </Card>
      {e.analysis && e.step >= 1 && (
        <Card title="研判与建议">
          <div style={{ lineHeight: 1.75 }}>{e.analysis.summary}</div>
          <ol style={{ lineHeight: 1.8, paddingLeft: 20, margin: '10px 0 0' }}>
            {e.analysis.suggestions.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ol>
        </Card>
      )}
      {e.step === 3 && next && (
        <Card title="现场处置">
          {next === 'done' && (
            <>
              <textarea
                rows={3}
                aria-label="现场反馈"
                maxLength={500}
                required
                value={feedback}
                onChange={(ev) => setFeedback(ev.target.value)}
                style={{
                  width: '100%',
                  resize: 'vertical',
                  border: '1px solid var(--line)',
                  borderRadius: 8,
                  padding: 10,
                  font: 'inherit',
                }}
                placeholder="填写现场情况、处置措施和处理结果"
              />
              <div className="row" style={{ margin: '12px 0', flexWrap: 'wrap' }}>
                <label className="btn sm">
                  <Icon name="ImagePlus" size={15} />
                  {photo ? '更换附件' : '添加照片'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    disabled={reading}
                    onChange={selectPhoto}
                  />
                </label>
                {photo && (
                  <button className="btn sm" onClick={() => setPhoto('')}>
                    移除
                  </button>
                )}
                <small className="muted">不超过 200 KB，仅在当前浏览器保存。请先遮盖人脸、车牌等个人信息。</small>
              </div>
            </>
          )}
          <button
            className="btn pri"
            disabled={reading || (next === 'done' && !feedback.trim())}
            onClick={() => actions.mobile(e.id, next, feedback.trim(), photo)}
          >
            {{ accepted: '确认接单', arrived: '确认到场', done: '提交现场反馈' }[next]}
          </button>
        </Card>
      )}
      {attachment && (
        <Card title="现场附件">
          <img src={attachment} alt="现场反馈照片" style={{ maxWidth: '100%', maxHeight: 260, borderRadius: 8 }} />
        </Card>
      )}
      <Card title="处置进度">
        {e.timeline.map((item, index) => (
          <div key={index} className="row" style={{ padding: '8px 0', gap: 12, alignItems: 'start' }}>
            <time className="num" style={{ color: 'var(--sg-600)' }}>
              {item.time}
            </time>
            <b>{item.actor}</b>
            <span className="grow">{item.text}</span>
          </div>
        ))}
        {e.archived && e.handleResult && !e.analysis && <div style={{ marginTop: 10 }}>{e.handleResult}</div>}
      </Card>
      {view && (
        <Modal
          title={view === 'video' ? camera.name + ' · 点位影像' : '值班通讯录'}
          width={580}
          onClose={() => setView(null)}
        >
          {view === 'video' ? (
            <div style={{ height: 280 }}>
              <CameraView preview cam={camera} />
            </div>
          ) : (
            STAFF.map((person) => (
              <div className="row" style={{ padding: '10px 0', gap: 14 }} key={person.id}>
                <b>{person.name}</b>
                <span className="grow">
                  {person.team} · {person.role}
                </span>
                <span>{person.phone}</span>
              </div>
            ))
          )}
        </Modal>
      )}
    </div>
  )
}
