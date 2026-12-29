import { useState } from 'react'
import { useStore, go, ui } from '../store'
import { providers, successfulCalls, useGateway } from '../data/modelGateway'
import { detectors } from '../data/modelLayers'
import { profileStatus } from './LocalModels'
import { Modal, Seg } from './common'
import Icon from './Icon'
import './ModelManagement.css'

const storage = 'park-model-register-v1'
function readFiles() {
  try {
    const entries = JSON.parse(localStorage.getItem(storage))
    if (entries && typeof entries === 'object' && !Array.isArray(entries)) return entries
  } catch {}
  return {}
}

function score(entry) {
  return entry.samples > 0 && entry.correct !== '' && Number(entry.correct) <= Number(entry.samples)
    ? (100 * entry.correct / entry.samples).toFixed(1) + '%' : '未评测'
}

function EditFile({ row, entry, save, close }) {
  const [draft, set] = useState({ version:row.version || '', location:row.location || '', calls:'', samples:'', correct:'', basis:'', ...entry })
  const [error, warn] = useState('')
  const field = name => ({
    value:draft[name], autoComplete:'off', onChange:e=>{ set({...draft, [name]:e.target.value}); warn('') },
  })
  const number = name => ({...field(name), type:'number', step:1, min:name === 'samples' ? 1 : 0, max:999999999})
  function commit(e) {
    e.preventDefault()
    if ((draft.samples === '') !== (draft.correct === '') || +draft.correct > +draft.samples)
      return warn('请同时填写样本数和正确数，正确数不能超过样本数。')
    if ((draft.samples || draft.calls) && !draft.basis.trim()) return warn('请补充评测依据或调用记录来源，便于复核。')
    if ([draft.version, draft.location, draft.basis].some(v => /sk-[a-z0-9_-]{10,}|Bearer\s+\S+/i.test(v)))
      return warn('档案不得包含密钥。')
    try { save({...draft, version:draft.version.trim(), location:draft.location.trim(), basis:draft.basis.trim()}) }
    catch { warn('浏览器无法保存档案，请检查存储设置。') }
  }
  return <Modal title={row.name+' · 模型档案'} width={590} icon="FilePenLine" onClose={close}
    foot={<><button className="btn" onClick={close}>取消</button><button type="submit" form="model-file" className="btn pri">保存档案</button></>}>
    <form id="model-file" className="mr-form" onSubmit={commit}>
      <div className="mr-wide mr-help">记录当前部署的资料，仅保存在本浏览器。请勿填写账号、密钥或业务明细。</div>
      <label>版本<input {...field('version')} maxLength={48} placeholder="按发布记录填写" /></label>
      <label>部署位置<input {...field('location')} maxLength={48} placeholder={row.host || '按部署清单填写'} /></label>
      {row.offlineCalls != null ? <div className="mr-wide mr-help">本批录像共 {row.offlineCalls} 帧，每帧离线检测一次。重复播放不计入调用次数。</div>
        : row.large ? <div className="mr-wide mr-help">模型标识　{row.model || '尚未配置'}　·　本页成功调用 {row.count} 次</div>
        : <label className="mr-wide">调用次数<input {...number('calls')} placeholder="按服务统计记录填写，未知可留空" /></label>}
      <label>评测样本数<input {...number('samples')} placeholder="已复核的总样本数" /></label>
      <label>判断正确数<input {...number('correct')} placeholder="符合评测标准的数量" /></label>
      <label className="mr-wide">评测依据与统计范围<input {...field('basis')} maxLength={160} placeholder="记录批次、统计周期或预测误差允许范围" /></label>
      <div className="mr-wide mr-score">准确率　<b>{score(draft)}</b><span>判断正确数 ÷ 评测样本数</span></div>
      {error && <div className="mr-wide" role="alert">{error}</div>}
    </form>
  </Modal>
}

export default function ModelManagement() {
  const { profiles, active } = useGateway()
  const demo = useStore(s=>s.inDemo)
  const [filter, setFilter] = useState('all')
  const [editing, edit] = useState(null)
  const [files, setFiles] = useState(readFiles)
  const rows = [...detectors.map(d => ({...d, key:d.id})), ...providers.map(p => {
    const cfg = profiles[p.id]
    let host = ''
    try { if (cfg.url) host = new URL(cfg.url).host } catch {}
    return {...p, key:JSON.stringify([p.id, cfg.model, cfg.url]), large:true, model:cfg.model, host,
      role:cfg.model || p.kind, source:demo ? '暂停调用' : profileStatus(cfg, active===p.id),
      count:successfulCalls(p.id,cfg), entry:'配置接口', path:'system/settings/'+p.id}
  })]
  const save = file => {
    const next = {...files,[editing.key]:file}
    localStorage.setItem(storage,JSON.stringify(next))
    setFiles(next)
    edit(null)
  }
  return <section className="mr-dashboard">
    <div className="mr-architecture">
      <div className="mr-stage">
        <div className="mr-emblem"><Icon name="ScanSearch" size={25}/></div>
        <div><h3>小模型检测</h3><p>识别安防事件并定位，预测用电高峰，诊断空调故障。</p></div>
      </div>
      <div className="mr-bridge"><Icon name="ArrowRight" size={20}/>检测依据</div>
      <div className="mr-stage mr-summary">
        <div className="mr-emblem"><Icon name="BrainCircuit" size={25}/></div>
        <div><h3>大模型研判与交互</h3><p>根据核实的指标解释异常、回答问题，辅助事件追溯和日报整理。</p></div>
      </div>
      <button className="btn" onClick={()=>ui.emit('openAI','小模型和大模型如何分工？')}><Icon name="MessagesSquare" size={16}/>查看分工</button>
    </div>
    <div className="mr-tools">
      <b>模型清单</b>
      <Seg value={filter} onChange={setFilter} items={[[ 'all','全部 '+rows.length ],['small','小模型 '+detectors.length],['large','大模型 '+providers.length]]}/>
      <span>{!demo && active ? providers.find(p=>p.id===active)?.label+' 已启用，提交摘要前需确认' : '业务查询使用本地规则，研判依据来自已有记录'}</span>
    </div>
    <table className="mr-table" aria-label="AI 模型清单">
      <thead><tr><th>模型名称</th><th>分层</th><th>版本</th><th>部署位置</th><th>调用次数</th><th>准确率</th><th>来源或状态</th><th>操作</th></tr></thead>
      <tbody>{rows.filter(row=>filter==='all'||(row.large?'large':'small')===filter).map(row=>{
        const file=files[row.key] || {}
        const version=file.version || row.version
        const location=file.location || row.host || row.location
        const count=row.offlineCalls ?? (row.large ? row.count : file.calls)
        return <tr key={row.id}>
          <td><div className={'mr-item'+(row.large?' mr-summary':'')}><span className="mr-emblem"><Icon name={row.icon} size={18}/></span>
            <div><strong>{row.name}</strong><small>{row.role}</small></div></div></td>
          <td><span className={row.large?'mr-llm':'mr-small'}>{row.large?'大模型':'小模型'}</span></td>
          <td>{version || <span className="mr-unset" title="版本未登记">—</span>}</td>
          <td>{location || <span className="mr-unset" title="部署位置未登记">{row.large?'待配置':'—'}</span>}</td>
          <td>{count != null && count!=='' ? <>{Number(count).toLocaleString()}<small>{row.large?'本页成功':row.offlineCalls!=null?'逐帧检测':'登记值'}</small></> : <span className="mr-unset">未统计</span>}</td>
          <td title={file.basis}>{file.samples ? <><b>{score(file)}</b><small>{file.correct} / {file.samples}</small></> : <span className="mr-unset">未评测</span>}</td>
          <td><span className={active===row.id && !demo ? 'mr-active':''}>{row.source}</span></td>
          <td><div className="mr-actions">
            {!demo && <button className="link" onClick={()=>edit(row)}>模型档案</button>}
            {row.path && !(demo && row.large) && <button className="link" onClick={()=>go('#/'+row.path)}>{row.entry}</button>}
            {demo && (!row.path || row.large) && <span className="mr-unset">仅查看</span>}
          </div></td>
        </tr>
      })}</tbody>
    </table>
    <div className="mr-foot"><Icon name="Info" size={15}/>“—”表示尚未登记。小模型调用次数取自离线记录或登记值。大模型只统计本页成功的业务请求，不含连接测试。准确率按复核样本计算。</div>
    {editing && !demo && <EditFile row={editing} entry={files[editing.key]} save={save} close={()=>edit(null)}/>}
  </section>
}
