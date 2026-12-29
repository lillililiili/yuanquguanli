import { useState, useEffect, useRef } from 'react'
import Icon, { CAT_ICON, CAT_COLOR } from './Icon'
import { AlertStatus, alertStage } from './AlertStatus'
import { Steps, AiBadge } from './common'
import EventInsights, { PendingInsights } from './EventInsights'
import CameraView from './CameraView'
import { actions, go, STEPS, SIM_DATE, useStore } from '../store'
import { STAFF, CAMERAS, BUILDING_BY_ID, PARK_NAME } from '../data/park'

const RISK_C = { 高: '#e5484d', 中: '#f08c2e', 低: '#3b82f6' }

export default function EventDetail({ e }) {
  const [thinking, setThinking] = useState(false)
  const [who, setWho] = useState(null)
  const analysisTimer = useRef(null)
  useEffect(() => {
    setWho(null)
    setThinking(false)
    return () => clearTimeout(analysisTimer.current)
  }, [e.id])
  const a = e.analysis
  const cam =
    CAMERAS.find((c) => c.id === e.loc?.cam) || (e.loc?.b === 'P1' ? CAMERAS.find((c) => c.id === 'CAM-P1-01') : null)
  if (!a) return <ArchivedView e={e} />
  const startAnalyze = () => {
    setThinking(true)
    analysisTimer.current = setTimeout(() => {
      setThinking(false)
      actions.analyze(e.id)
    }, 1600)
  }
  const processed = e.archived || e.step >= 4
  const c = processed ? '#078679' : CAT_COLOR[e.cat]
  const riskColor = processed ? '#587084' : RISK_C[a.risk.level]
  const registered = e.linkage.filter(l => e.linkDone[l.key]).length
  const records = [
    ...e.timeline,
    ...e.linkage.filter(l => e.linkDone[l.key]).map(l => ({
      link: true, time: e.linkDone[l.key], actor: l.sys, text: l.result,
    })),
  ].sort((x, y) => x.time.localeCompare(y.time))
  const assignee = STAFF.find((s) => s.id === e.assignee)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0, overflowWrap: 'anywhere' }}>
      <div className="card" style={{ padding: '14px 18px' }}>
        <div className="row" style={{ gap: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: c + '18',
              color: c,
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Icon name={CAT_ICON[e.cat]} size={22} />
          </div>
          <div className="grow">
            <div className="row" style={{ gap: 8 }}>
              <b style={{ fontSize: 19 }}>{e.title}</b>
              <AlertStatus e={e} />
              <span className="tag gray">{e.cat}</span>
              <span className="muted num" style={{ fontSize: 12 }}>
                {e.id}
              </span>
            </div>
            <div className="row muted" style={{ fontSize: 12.5, marginTop: 4, gap: 14 }}>
              <span className="row" style={{ gap: 4 }}>
                <Icon name="MapPin" size={13} />
                {e.place}
              </span>
              <span className="row" style={{ gap: 4 }}>
                <Icon name="Clock" size={13} />
                发现于 {e.time}{!processed && ` · 初始等级 ${e.level}`}
              </span>
              <span className="row" style={{ gap: 4 }}>
                <Icon name="Cpu" size={13} />
                {e.source.model} · {e.source.mode}
                {e.source.conf != null && ' · 置信度 ' + Math.round(e.source.conf * 100) + '%'}
              </span>
            </div>
          </div>
          {e.loc?.b && BUILDING_BY_ID[e.loc.b] && (
            <button className="btn" onClick={() => go(`#/twin/${e.loc.b}/${e.loc.f}/${e.loc.dev}`)}>
              <Icon name="Box" size={15} />
              孪生定位
            </button>
          )}
        </div>
        <div style={{ marginTop: 10 }}>
          <Steps e={e} />
        </div>
      </div>

      <div className="ev-work">
        {/* 左：AI 研判 */}
        <div
          className={'card glow ev-insights' + (processed ? ' ev-processed' : '')}
          id="ev-analysis"
        >
          <div className="row">
            <span className="ai-title">
              <Icon name="BrainCircuit" size={19} />
              {processed ? 'AI 研判记录' : 'AI 智能研判'}
            </span>
            {e.step >= 1 && (
              <span
                className={'tag'}
                style={{
                  marginLeft: 'auto',
                  color: riskColor,
                  borderColor: riskColor + '55',
                  background: riskColor + '12',
                  fontSize: 13,
                  padding: '2px 10px',
                }}
              >
                {e.step >= 4 ? '初判' : ''}{a.risk.level}风险 · {a.risk.score} 分
              </span>
            )}
          </div>
          {e.step < 1 ? (
            <PendingInsights e={e}>
              <div style={{ padding: '28px 0', textAlign: 'center' }}>
                {thinking ? (
                  <div>
                    <div className="thinking">
                      <i />
                      <i />
                      <i />
                    </div>
                    <div className="muted" style={{ marginTop: 10 }}>
                      正在整理事件依据…
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="muted" style={{ marginBottom: 12 }}>
                      查看业务记录中的风险、影响范围和处置建议
                    </div>
                    <button className="btn pri lg" onClick={startAnalyze}>
                      <Icon name="Sparkles" size={16} />
                      启动 AI 研判
                    </button>
                  </>
                )}
              </div>
            </PendingInsights>
          ) : (
            <EventInsights e={e} />
          )}
        </div>

        {/* 右：联动 + 流程动作 */}
        <div className="ev-side">
          <div className="card ev-links" id="ev-linkage">
            <div className="row">
              <b className="ev-heading"><Icon name="Network" size={18} />联动任务</b>
              <AiBadge>AI 推荐</AiBadge>
              <span className="ev-count" aria-live="polite">
                <b className="num">{registered}/{e.linkage.length}</b> 已登记
              </span>
            </div>
            <div className="ev-track" aria-hidden="true">
              {e.linkage.map((l, i) => <i className={i < registered ? 'done' : ''} key={l.key} />)}
            </div>
            {cam && e.linkDone.video && (
              <div style={{ height: 150, marginTop: 10 }}>
                <CameraView cam={cam} preview alert={!processed} />
              </div>
            )}
            <div style={{ marginTop: 8 }}>
              {e.linkage.map((l) => {
                const done = e.linkDone[l.key]
                return (
                  <div
                    key={l.key}
                    className={'ev-task' + (done ? ' is-done' : '')}
                  >
                    <span className="ev-task-icon">
                      <Icon name={done ? 'CircleCheck' : TASK_ICONS[l.key] || 'ClipboardList'} size={18} />
                    </span>
                    <div className="grow">
                      <div className="ev-task-name">{l.label}</div>
                      <div className="ev-info">{l.sys}</div>
                      {done && (
                        <div style={{ fontSize: 12, color: 'var(--sg-600)', marginTop: 2 }}>
                          {done} · {l.result}
                        </div>
                      )}
                    </div>
                    {done && <span className="tag green">{l.key === 'video' ? '已查看' : l.key === 'order' ? '已关联' : '已登记'}</span>}
                    {!done && e.archived && <span className="tag gray">未登记</span>}
                    {!done && !e.archived && (
                      <button className="btn sm ghost" title={e.step < 1 ? '完成研判后可登记' : l.label} disabled={e.step < 1} onClick={() => actions.runLink(e.id, l.key)}>
                        {l.key === 'video' ? '查看' : l.key === 'order' ? '关联' : '登记'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          <div className="card ev-action" id="ev-action">
            <ActionPanel key={e.id} e={e} who={who} setWho={setWho} assignee={assignee} />
          </div>
        </div>
      </div>

      <div id="ev-history" className="card" style={{ padding: '12px 18px' }}>
        <div className="ev-heading"><Icon name="History" size={18} /><span>全过程留痕</span><small>共 {records.length} 条记录</small></div>
        {e.feedbackPhoto && (
          <div style={{ marginTop: 12 }}>
            <img
              src={e.feedbackPhoto}
              alt="现场反馈照片"
              style={{ maxHeight: 240, maxWidth: '100%', borderRadius: 8 }}
            />
          </div>
        )}
        <ol className="ev-records">
          {records.map((t, i) => (
            <li key={i}>
              <div>
                <b className="num">{t.time}</b>
                <span className={'tag ' + (t.link ? 'blue' : t.actor.startsWith('AI') ? 'purple' : 'green')}>
                  {t.link ? '联动' : t.sub ? '处置' : STEPS[t.step]}
                </span>
                <span>{t.actor}</span>
              </div>
              <p>{t.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

const TASK_ICONS = {
  video: 'Video', fan: 'Fan', load: 'Zap', notify: 'BellRing', door: 'DoorOpen', ac: 'Snowflake',
  room: 'Building2', owner: 'Car', sms: 'MessageSquare', broadcast: 'Megaphone', light: 'Lightbulb',
  power: 'Power', alarm: 'Siren',
}

function ActionPanel({ e, who, setWho, assignee }) {
  const a = e.analysis
  const rec = STAFF.find((s) => s.id === a.assignee)
  const [feedback, setFeedback] = useState('')
  const [review, setReview] = useState('')
  const push = useStore((s) => s.sys.push)
  const channels = [
    ['app', 'APP 推送'],
    ['sms', '短信'],
    ['screen', '大屏弹窗'],
    ['voice', '语音外呼'],
  ]
    .filter(([key]) => push?.[key] && (key !== 'voice' || e.level === '紧急'))
    .map(([, name]) => name)
  const feedbackStyle = {
    width: '100%',
    resize: 'vertical',
    border: '1px solid var(--line)',
    borderRadius: 8,
    padding: '9px 10px',
    lineHeight: 1.6,
    font: 'inherit',
    marginTop: 8,
    minHeight: 76,
  }

  if (e.step === 0) return <Hint icon="Sparkles" t="等待研判" d="研判完成后可登记预警信息。" />
  if (e.step === 1)
    return (
      <div>
        <div className="ev-heading">
          <Icon name="Megaphone" size={18} />预警通知
          <span className={'tag l-' + e.level}>
            {e.level === '紧急' ? '一级预警' : e.level === '重要' ? '二级预警' : '三级预警'}
          </span>
        </div>
        <div className="ev-notice">
          <span>通知对象</span><div>值班长、{rec?.team}、{e.level === '紧急' ? '分管领导' : '责任部门'}</div>
          <span>计划渠道</span>
          <div className="ev-channels">
            {(channels.length ? channels : ['站内登记']).map(name => <span key={name}>{name}</span>)}
          </div>
        </div>
        <div className="ev-message">
          <b>通知预览</b>
          <div>{e.time}，{e.place}发现{e.title}。{e.metric.label}为 {e.metric.value}。请{rec?.team}到场核实，反馈处置结果。</div>
        </div>
        <button className="btn pri lg" style={{ width: '100%', marginTop: 14 }} onClick={() => actions.notify(e.id)}>
          <Icon name="Megaphone" size={16} />
          登记预警通知
        </button>
      </div>
    )
  if (e.step === 2)
    return (
      <div>
        <div className="row">
          <b style={{ fontSize: 15 }}>智能派单</b>
          <AiBadge>AI 推荐处置人</AiBadge>
        </div>
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {[rec, ...STAFF.filter((s) => s.id !== rec.id).slice(0, 2)].map((s) => {
            const on = (who || rec.id) === s.id
            return (
              <div
                key={s.id}
                onClick={() => setWho(s.id)}
                className="row"
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid ' + (on ? 'var(--sg-400)' : 'var(--line)'),
                  background: on ? 'var(--sg-50)' : '#fff',
                  cursor: 'pointer',
                }}
              >
                <div className="avatar" style={{ width: 30, height: 30, background: 'var(--sg-100)', fontSize: 13 }}>
                  {s.name[0]}
                </div>
                <div className="grow">
                  <b>{s.name}</b>{' '}
                  <span className="muted" style={{ fontSize: 12 }}>
                    {s.role} · {s.pos}
                  </span>
                  {s.id === rec.id && (
                    <div style={{ fontSize: 11.5, color: 'var(--sg-600)' }}>推荐：{a.assigneeWhy}</div>
                  )}
                </div>
                <Icon name={on ? 'CircleCheck' : 'Circle'} size={17} color={on ? '#0a8f80' : '#c2cfcc'} />
              </div>
            )
          })}
        </div>
        <button
          className="btn pri lg"
          style={{ width: '100%', marginTop: 12 }}
          onClick={() => actions.dispatch(e.id, who || rec.id)}
        >
          <Icon name="Send" size={16} />
          确认派单
        </button>
      </div>
    )
  if (e.step === 3)
    return (
      <div>
        <b style={{ fontSize: 15 }}>{alertStage(e) === '处置中' ? '现场处置中' : '等待现场处置'}</b>
        <div className="row" style={{ marginTop: 10, padding: 10, background: '#f6f9f8', borderRadius: 8 }}>
          <div className="avatar" style={{ background: 'var(--sg-100)' }}>
            {assignee?.name[0]}
          </div>
          <div className="grow">
            <b>{assignee?.name}</b> <span className="muted">{assignee?.role}</span>
            <div style={{ fontSize: 12, color: 'var(--sg-600)' }}>
              {{ assigned: '已派单，等待接单', accepted: '已接单，正在前往现场', arrived: '已到达现场，处置中' }[
                e.mobile
              ] || '处置中'}
            </div>
          </div>
          <span className="muted" style={{ fontSize: 12 }}>
            {assignee?.phone}
          </span>
        </div>
        {e.mobile === 'arrived' && (
          <label style={{ display: 'block', marginTop: 12 }}>
            现场反馈
            <textarea
              style={feedbackStyle}
              rows={3}
              value={feedback}
              onChange={(ev) => setFeedback(ev.target.value)}
              maxLength={500}
              placeholder="填写现场情况、处置措施和处理结果"
              required
            />
          </label>
        )}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          {e.mobile === 'assigned' && (
            <button className="btn pri grow" onClick={() => actions.mobile(e.id, 'accepted')}>
              <Icon name="ClipboardCheck" size={15} />
              确认接单
            </button>
          )}
          {e.mobile === 'accepted' && (
            <button className="btn pri grow" onClick={() => actions.mobile(e.id, 'arrived')}>
              <Icon name="MapPinCheck" size={15} />
              确认到场
            </button>
          )}
          {e.mobile === 'arrived' && (
            <button
              className="btn pri grow"
              disabled={!feedback.trim()}
              onClick={() => actions.mobile(e.id, 'done', feedback.trim())}
            >
              <Icon name="ClipboardCheck" size={15} />
              提交现场反馈
            </button>
          )}
        </div>
      </div>
    )
  if (e.step === 4)
    return (
      <div>
        <div className="row">
          <b style={{ fontSize: 15 }}>结果复核</b>
        </div>
        <div
          style={{
            fontSize: 13,
            margin: '10px 0',
            padding: 10,
            background: '#f6f9f8',
            borderRadius: 8,
            lineHeight: 1.6,
            overflowWrap: 'anywhere',
          }}
        >
          <b>现场反馈：</b>
          {e.handleResult}
        </div>
        <label>
          复核意见
          <textarea
            rows={3}
            style={feedbackStyle}
            maxLength={500}
            required
            value={review}
            onChange={(ev) => setReview(ev.target.value)}
            placeholder="核对处置结果，填写复核依据和结论"
          />
        </label>
        <button
          className="btn pri lg"
          style={{ width: '100%', marginTop: 12 }}
          disabled={!review.trim()}
          onClick={() => actions.review(e.id, review.trim())}
        >
          <Icon name="ScanSearch" size={16} />
          确认复核通过
        </button>
      </div>
    )
  if (e.step === 5)
    return (
      <div>
        <b style={{ fontSize: 15 }}>归档确认</b>
        <div
          style={{
            fontSize: 13,
            margin: '10px 0',
            padding: 10,
            background: '#f3faf8',
            borderRadius: 8,
            lineHeight: 1.6,
          }}
        >
          <b style={{ color: 'var(--sg-600)' }}>复核结论：</b>
          {e.review}
        </div>
        <div style={{ fontSize: 12.5, lineHeight: 1.6 }} className="muted">
          归档后可下载包含处置过程和复核意见的事件报告。
        </div>
        <button
          className="btn pri lg"
          style={{ width: '100%', marginTop: 12 }}
          onClick={() => {
            actions.archive(e.id)
            go('#/events/' + e.id)
          }}
        >
          <Icon name="Archive" size={16} />
          归档并生成报告
        </button>
      </div>
    )
  return (
    <div>
      <div className="row">
        <Icon name="BadgeCheck" size={22} color="#0a8f80" />
        <b style={{ fontSize: 15, color: 'var(--sg-600)' }}>事件已闭环</b>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, margin: '12px 0' }}>
        <div style={{ background: '#f3faf8', borderRadius: 8, padding: 10 }}>
          <div className="muted" style={{ fontSize: 12 }}>
            本次闭环用时
          </div>
          <b className="num" style={{ fontSize: 24, color: 'var(--sg-600)' }}>
            {e.minutes || e.effect?.minutes}
            <small style={{ fontSize: 12 }}> 分钟</small>
          </b>
        </div>
        <div style={{ background: '#f6f6f6', borderRadius: 8, padding: 10 }}>
          <div className="muted" style={{ fontSize: 12 }}>
            归档时间
          </div>
          <b className="num" style={{ fontSize: 24, color: '#8a9a98' }}>
            {e.closedAt || e.timeline.at(-1)?.time}
          </b>
        </div>
      </div>
      <div style={{ fontSize: 12.8, lineHeight: 1.6 }}>
        <b>后续建议：</b>
        {e.knowledge}
      </div>
      <button className="btn" style={{ marginTop: 10 }} onClick={() => downloadReport(e)}>
        <Icon name="Download" size={15} />
        下载事件报告
      </button>
    </div>
  )
}

function Hint({ icon, t, d }) {
  return (
    <div style={{ textAlign: 'center', padding: '24px 6px' }}>
      <Icon name={icon} size={30} color="#22a596" />
      <div style={{ fontWeight: 700, marginTop: 8 }}>{t}</div>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
        {d}
      </div>
    </div>
  )
}

function ArchivedView({ e }) {
  const actor = STAFF.find((x) => x.id === e.assignee)?.name || '未分配'
  return (
    <div className="card" style={{ padding: 20 }}>
      <div className="row" style={{ gap: 10 }}>
        <b style={{ fontSize: 19 }}>{e.title}</b>
        <AlertStatus e={e} />
      </div>
      <div className="muted" style={{ marginTop: 6 }}>
        {e.id} · {e.place}
      </div>
      <div className="kv" style={{ marginTop: 14 }}>
        <span>发现时间</span>
        <span className="num">
          {SIM_DATE} {e.time}
        </span>
        <span>闭环时间</span>
        <span className="num">
          {SIM_DATE} {e.closedAt || e.timeline.at(-1)?.time}
        </span>
        <span>闭环用时</span>
        <span className="num">{e.minutes} 分钟</span>
          <span>小模型检测</span>
        <span>
          {e.source.model}（{e.source.mode}）
        </span>
          <span>大模型研判</span>
          <span>本条档案仅保留发现和处置记录，未留存模型结论。</span>
        <span>处置人</span>
        <span>{actor}</span>
        {e.handleResult && (
          <>
            <span>处置结果</span>
            <span>{e.handleResult}</span>
          </>
        )}
        {e.review && (
          <>
            <span>复核意见</span>
            <span>{e.review}</span>
          </>
        )}
      </div>
      <div className="sec-t">
        <Icon name="ListChecks" size={15} />
        处置留痕
      </div>
      {e.timeline.map((t, i) => (
        <div key={i} style={{ fontSize: 12.5, marginBottom: 5 }}>
          <span className="num" style={{ color: 'var(--sg-600)' }}>
            {t.time}
          </span>{' '}
          <span className="tag green">{STEPS[t.step]}</span> {t.actor} · {t.text}
        </div>
      ))}
      <button className="btn" style={{ marginTop: 10 }} onClick={() => downloadReport(e)}>
        <Icon name="Download" size={15} />
        下载事件报告
      </button>
    </div>
  )
}

const htmlText = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

export function downloadReport(e) {
  const a = e.analysis
  const owner = STAFF.find((person) => person.id === e.assignee)
  const fields = [
    ['事件编号', e.id],
    ['事件名称', e.title],
    ['初始告警等级', e.level],
    ['事件位置', e.place],
    ['发现时间', SIM_DATE + ' ' + e.time],
    ['归档时间', SIM_DATE + ' ' + (e.closedAt || e.timeline.at(-1)?.time)],
    ['处置人', owner?.name || '未分配'],
    ['闭环用时', e.minutes + ' 分钟'],
    ['发现方式', e.source.model],
    ['事件类别', e.cat],
  ]
  const html = `<!doctype html><meta charset="utf-8"><title>${htmlText(e.title)}-事件报告</title><style>body{font-family:"Microsoft YaHei",sans-serif;max-width:820px;margin:30px auto;color:#222;line-height:1.7;overflow-wrap:anywhere}h1{color:#00796e;border-bottom:3px solid #00796e;padding-bottom:8px}h2{font-size:18px}td{border:1px solid #ccc;padding:6px 10px}td:nth-child(odd){background:#f0f8f7;white-space:nowrap}table{border-collapse:collapse;width:100%}.m{color:#62757a;font-size:13px}</style>
<h1>事件处置报告</h1><p class="m">${htmlText(PARK_NAME)} · 事件中心 · ${htmlText(e.id)}</p>
<table>${fields.map(([k, v], i) => `${i % 2 ? '' : '<tr>'}<td>${k}</td><td>${htmlText(v)}</td>${i % 2 ? '</tr>' : ''}`).join('')}</table>
${a ? `<h2>研判结论</h2><p>${htmlText(a.summary)}</p><ul>${a.causes.map((c) => `<li>${htmlText(c.text)}（${c.w}%，${htmlText(c.src)}）</li>`).join('')}</ul>` : ''}
<h2>处置过程</h2><ul>${e.timeline.map((t) => `<li>${htmlText(t.time)} [${STEPS[t.step]}] ${htmlText(t.actor)} · ${htmlText(t.text)}</li>`).join('')}</ul>
${[
  ['处置结果', e.handleResult],
  ['复核意见', e.review],
  ['后续建议', e.knowledge],
]
  .filter(([, v]) => v)
  .map(([k, v]) => `<h2>${k}</h2><p>${htmlText(v)}</p>`)
  .join('')}`
  const blob = new Blob([html], { type: 'text/html' })
  const u = URL.createObjectURL(blob)
  const l = document.createElement('a')
  l.href = u
  l.download = `${e.id}-${e.title}-事件报告.html`
  l.click()
  setTimeout(() => URL.revokeObjectURL(u), 1000)
}
