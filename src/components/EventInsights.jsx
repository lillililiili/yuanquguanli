import { useId, useRef } from 'react'
import Icon from './Icon'
import ModelReview from './ModelReview'
import { detectionFor } from '../data/modelLayers'
import './EventInsights.css'

function LayerHeading({ detection, pending = false }) {
  return (
    <div className={'ev-layer' + (detection ? ' ev-detection' : ' ev-interpretation')}>
      <h3>
        <Icon name={detection ? 'ScanSearch' : 'BrainCircuit'} size={17} />
        {detection ? '小模型检测' : '大模型研判'}
      </h3>
      <span>
        {detection
          ? [detection.name, detection.source].filter(Boolean).join(' · ')
          : pending ? '等待研判' : '原结论来自业务研判记录'}
      </span>
    </div>
  )
}

// Only provide the selected operational readings. Evidence may also contain network addresses and camera IDs.
const reportable = new Set(['湿度', 'F-02 电流', '2#变负载率', '绕组温度', '设定温度', 'CO₂', '置信度', '人数', '温度', 'CO', '烟感', '回路电流', '风机运行异常', '传感器异常', '振动光纤'])
function reviewText(e, detection) {
  const m = e.metric
  return [
    e.cat + '类事件，发现于 ' + e.time,
    '检测来源 ' + detection.name,
    m.label.replace(/^\d+F\s*/, '') + ' ' + m.value + '，参考 ' + m.thr,
    ...e.analysis.evidence.filter(x => reportable.has(x.k)).map(x => x.k + ' ' + x.v),
  ].join('\n')
}

function Forecast({ data }) {
  const gid = useId().replace(/:/g, '')
  const { values, limit, unit } = data
  const floor = Math.min(...values, limit)
  const span = Math.max(...values, limit) - floor || 1
  const y = v => 55 - ((v - floor) / span) * 39
  const xy = values.map((v, i) => [5 + 290 * i / (values.length - 1), y(v)])
  const path = xy.map(p => p.join(',')).join(' ')
  return (
    <div className="ev-forecast">
      <div className="ev-legend">
        <span>{data.label}</span>
        <span>告警线 {limit}{unit}</span>
      </div>
      <div className="ev-plot" role="img" aria-label={data.label + '，从发现时起依次为 ' + values.join('、') + unit}>
        <svg viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#12b7a2" stopOpacity=".25" />
            <stop offset="1" stopColor="#12b7a2" stopOpacity=".015" />
          </linearGradient></defs>
          <polygon points={'5,60 ' + path + ' 295,60'} fill={'url(#' + gid + ')'} />
          <line x1="0" y1={y(limit)} x2="300" y2={y(limit)} stroke="#f07960" strokeDasharray="4 3" />
          <polyline points={path} fill="none" stroke="#039c8d" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {values.map((v,i) => (
          <span className={'ev-point num' + (v >= limit ? ' over' : '')} key={i}
            style={{ left: xy[i][0] / 3 + '%', top: y(v) / .6 + '%' }}>
            <b>{v}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

function Evidence({ e, detection }) {
  const dlg = useRef(null)
  const a = e.analysis
  return (
    <>
      <button className="link ev-more" onClick={() => dlg.current.showModal()} aria-haspopup="dialog">
        <Icon name="FileSearch" size={15} />查看详细依据
      </button>
      <dialog ref={dlg} className="ev-evidence-dialog" aria-labelledby="ev-evidence-heading"
        onClick={ev => { if (ev.target === dlg.current) dlg.current.close() }}>
        <div>
          <header>
            <Icon name="FileSearch" size={20} />
            <b id="ev-evidence-heading">{e.title} · 研判依据</b>
            <button className="hbtn" aria-label="关闭研判依据" onClick={() => dlg.current.close()}><Icon name="X" size={20} /></button>
          </header>
          <section>
            <div className="ev-info">{e.place}　·　{e.time}　·　{e.id}</div>
            <LayerHeading detection={detection} />
            <p>{detection.detail}</p>
            <div className="ev-evidence-grid">
              {a.evidence.map(x => <div key={x.k}><span>{x.k}</span><b>{x.v}</b></div>)}
            </div>
            <LayerHeading />
            <p>{a.summary}</p>
            <h4>各项依据在本次判断中的权重</h4>
            {[...a.causes].sort((a,b) => b.w - a.w).map(x => <div key={x.text} className="ev-data-row">
              <b className="num">{x.w}%</b><span>{x.text}</span><small>{x.src}</small>
            </div>)}
            <h4>记录中关联的模型和规则</h4>
            <div className="ev-info">{a.models.join('、')}</div>
          </section>
        </div>
      </dialog>
    </>
  )
}

export function PendingInsights({ e, children }) {
  const detection = detectionFor(e)
  return (
    <>
      <LayerHeading detection={detection} />
      <p className="ev-detected">{detection.detail}</p>
      <LayerHeading pending />
      {children}
    </>
  )
}

export default function EventInsights({ e }) {
  const { metric, analysis: a } = e
  const { impact, forecast } = a
  const detection = detectionFor(e)
  const peopleUnit = impact.text.includes('人次') ? '人次' : '人'
  return (
    <>
      <LayerHeading detection={detection} />
      <div className="ev-overview">
        <div className="ev-reading">
          <span>{metric.label} · 发现时</span>
          <strong className="num">{metric.value}</strong>
          <span>{metric.thr.endsWith('℃') ? '运行阈值' : '参考值'}　{metric.thr}</span>
        </div>
        {forecast ? <Forecast data={forecast} /> : (
          <div className="ev-key-data">
            {a.evidence.slice(0, 3).map(x => <div key={x.k}><span>{x.k}</span><b>{x.v}</b></div>)}
          </div>
        )}
      </div>
      <LayerHeading />
      <p className="ev-conclusion">{a.summary}</p>
      <div className="ev-range">
        <b><Icon name="MapPinned" size={16} />可能影响</b>
        <span>{impact.text}</span>
        <div>
          {impact.people > 0 && <span><Icon name="Users" size={15} />{impact.people} {peopleUnit}</span>}
          <span><Icon name="Cpu" size={15} />{impact.devices} 台设备</span>
        </div>
      </div>
      <div className="ev-subhead">
        <Icon name="GitBranch" size={17} />判断依据
        <small>按权重排序</small><Evidence e={e} detection={detection} />
      </div>
      <div className="ev-reasons">
        {[...a.causes].sort((a,b) => b.w - a.w).map(x => (
          <div className="ev-reason" key={x.text}>
            <span className="num">{x.w}%</span>
            <i><i style={{ width: x.w + '%' }} /></i>
            <span>{x.text}</span>
          </div>
        ))}
      </div>
      <div className="ev-subhead"><Icon name="ListChecks" size={17} />处置建议</div>
      <ol className="ev-suggestions">
        {a.suggestions.map(x => <li key={x}>{x}</li>)}
      </ol>
      <ModelReview key={e.id} text={reviewText(e, detection)} purpose="研判" />
    </>
  )
}
