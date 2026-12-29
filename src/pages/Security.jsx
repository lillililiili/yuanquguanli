import { useMemo, useState } from 'react'
import {
  Card,
  Kpi,
  AiBadge,
  Bar,
  Switch,
  Modal,
  usePaged,
  Pager,
  SearchBox,
  Sel,
  Loading,
  Empty,
  FilterBar,
  downloadCSV,
} from '../components/common'
import { monitoringWall } from '../data/footage'
import { CAMERAS } from '../data/park'
import { accessAt, P_GATES, C_GATES } from '../data/access'
import CameraView, { ParkPlayer } from '../components/CameraView'
import Icon from '../components/Icon'
import { useStore, actions, go, useTick, fmtTime, toast, SIM_DATE } from '../store'

const ALGOS = [
  ['DAST-Mamba 异常事件识别', '退化感知 + 时空融合', 95.6],
  ['周界入侵 / 攀爬', '周界 24 路', 97.1],
  ['消防通道占用', '停车场/楼道 18 路', 96.8],
  ['烟火识别', '全域 186 路', 95.9],
  ['人员离岗 / 睡岗', '配电房/消控室', 98.2],
  ['人员聚集 / 尾随', '出入口 22 路', 95.2],
  ['未戴安全帽 / 口罩', '后厨/施工区', 96.4],
  ['电动车进电梯', '电梯轿厢 12 路', 97.5],
]

const category = (e) => ['安防', '消防', '通行'].includes(e.cat)
const fenceCam = CAMERAS.find((cam) => cam.scene === 'fence')
const toSecond = (t) => t.split(':').reduce((acc, n) => acc * 60 + Number(n), 0)
const cameraFor = (x) => {
  if (x.loc?.cam) return CAMERAS.find((c) => c.id === x.loc.cam)
  const place = x.gate || x.place
  if (place === '主入口人行闸机') return CAMERAS.find((c) => c.scene === 'gate')
  if (/^车辆(出|入)/.test(place)) return CAMERAS.find((c) => c.scene === 'carGate')
  if (place.includes('北侧周界')) return fenceCam
  if (place.includes('配电房')) return CAMERAS.find((c) => c.scene === 'room')
  if (place.includes('后厨')) return CAMERAS.find((c) => c.scene === 'kitchen')
}

// 识别流水使用通行台账和事件中心同一批记录。录像单独查看，不作人员身份凭证。
function buildRecords(access, events) {
  const entries = access
    .filter((x) => /车牌|人脸|二维码/.test(x.way))
    .map((x) => {
      const type = x.car ? '车辆' : x.kind === 'v' ? '访客' : '人员'
      return {
        i: x.k,
        t: x.t,
        type,
        r: type + ' · ' + x.dir + '园',
        place: x.gate,
        cam: cameraFor(x),
        obj: x.obj,
        warn: x.res !== '通过',
        act: x.res,
        reason: x.why,
        origin: x.way,
        c: null,
      }
    })
  for (const e of events) {
    const type = /车辆|停车场/.test(e.title + e.place) ? '车辆' : /访客/.test(e.title) ? '访客' : '行为'
    entries.push({
      i: e.id,
      t: toSecond(e.time),
      type,
      r: e.title,
      place: e.place,
      cam: cameraFor(e),
      obj: e.id,
      warn: true,
      act: e.archived ? '已归档' : e.step >= 3 ? '处理中' : '待处理',
      origin: e.source.mode?.includes('推演') ? e.source.mode : e.source.model,
      c: e.source.mode === '预案推演' || e.source.conf == null ? null : e.source.conf.toFixed(2),
      event: e.id,
    })
  }
  return entries.sort((a, b) => b.t - a.t)
}

function RecordDetail({ snap, onClose, fromList = false }) {
  const [play, setPlay] = useState(false)
  return (
    <Modal
      title={`识别记录 · ${snap.place}`}
      icon="ScanFace"
      width={510}
      onClose={onClose}
      foot={
        <>
          {snap.cam && (
            <button className="btn" onClick={() => setPlay(true)}>
              <Icon name="Video" size={14} />
              查看参考影像
            </button>
          )}
          {snap.event && (
            <button className="btn pri" onClick={() => go('#/events/' + snap.event)}>
              查看事件
            </button>
          )}
          <button className="btn" onClick={onClose}>
            {fromList ? '返回列表' : '关闭'}
          </button>
        </>
      }
    >
      <div className="kv">
        <span>记录时间</span>
        <span className="num">
          {SIM_DATE} {fmtTime(snap.t)}
        </span>
        <span>识别结果</span>
        <span>{snap.r}</span>
        <span>记录来源</span>
        <span>{snap.origin}</span>
        <span>{snap.event ? '事件编号' : '识别对象'}</span>
        <span>{snap.obj}</span>
        {snap.c && (
          <>
            <span>置信度</span>
            <span className="num">{snap.c}</span>
          </>
        )}
        <span>点位</span>
        <span>
          {snap.place}
          {snap.cam && `（${snap.cam.id}）`}
        </span>
        <span>处置状态</span>
        <span>
          {snap.act} {snap.reason}
        </span>
      </div>
      {snap.cam && (
        <p className="muted" style={{ fontSize: 12 }}>
          参考影像与该条记录的人员、车辆无关。
        </p>
      )}
      {play && <ParkPlayer cam={snap.cam} close={() => setPlay(false)} />}
    </Modal>
  )
}

function RecogModal({ rows, now, onClose }) {
  // 保持翻页、筛选、导出处于同一个时间截面，避免新记录造成分页错位。
  const [{ all, until }] = useState(() => ({ all: rows, until: now }))
  const [ty, setTy] = useState('全部类型')
  const [cam, setCam] = useState('全部点位')
  const [only, setOnly] = useState('全部')
  const [q, setQ] = useState('')
  const places = useMemo(
    () => Array.from(new Set([...P_GATES, ...C_GATES.in, ...C_GATES.out, ...all.map((x) => x.place)])),
    [all],
  )
  const list = all.filter(
    (x) =>
      (ty === '全部类型' || x.type === ty) &&
      (cam === '全部点位' || x.place === cam) &&
      (only === '全部' || x.warn) &&
      (!q || (x.obj + x.r + x.place + x.i).includes(q.trim())),
  )
  const pg = usePaged(list, 10)
  const [snap, setSnap] = useState(null)
  if (snap) return <RecordDetail snap={snap} fromList onClose={() => setSnap(null)} />
  return (
    <Modal title="识别记录" icon="ScanEye" width={1040} onClose={onClose}>
      <FilterBar
        right={
          <button
            className="btn sm"
            disabled={!list.length}
            title={list.length ? '导出筛选结果' : '暂无可导出记录'}
            onClick={() => {
              downloadCSV(`识别记录_${SIM_DATE}.csv`, [
                ['时间', '点位', '识别结果', '对象或事件', '来源', '处置', '置信度', '记录编号'],
                ...list.map((x) => [
                  SIM_DATE + ' ' + fmtTime(x.t),
                  x.place,
                  x.r,
                  x.obj,
                  x.origin,
                  x.act,
                  x.c ?? '',
                  x.i,
                ]),
              ])
              toast(`已导出 ${list.length} 条识别记录`, 'success')
            }}
          >
            <Icon name="Download" size={13} />
            导出
          </button>
        }
      >
        <span className="muted" style={{ fontSize: 12.5 }}>
          {SIM_DATE} 截至 {fmtTime(until)}
        </span>
        <Sel
          value={ty}
          onChange={(v) => {
            setTy(v)
            pg.reset()
          }}
          items={['全部类型', '人员', '访客', '车辆', '行为']}
        />
        <Sel
          value={cam}
          onChange={(v) => {
            setCam(v)
            pg.reset()
          }}
          items={['全部点位', ...places]}
        />
        <Sel
          value={only}
          onChange={(v) => {
            setOnly(v)
            pg.reset()
          }}
          items={['全部', '仅异常']}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v)
            pg.reset()
          }}
          placeholder="对象 / 编号 / 结果"
        />
      </FilterBar>
      <Loading on={pg.loading}>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>时间</th>
              <th>点位</th>
              <th>识别结果</th>
              <th>对象 / 事件</th>
              <th>记录来源</th>
              <th>处置</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((x) => (
              <tr key={x.i} className="hov" onClick={() => setSnap(x)}>
                <td className="num">{fmtTime(x.t)}</td>
                <td>{x.place}</td>
                <td>{x.warn ? <span className="tag orange">{x.r}</span> : x.r}</td>
                <td>{x.obj}</td>
                <td className="num" style={{ color: 'var(--sg-600)' }}>
                  {x.origin}
                </td>
                <td className="muted">{x.act}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty text="没有符合条件的记录" />}
      </Loading>
      <Pager pg={pg} sizes={[10, 15, 30, 50, 100]} />
    </Modal>
  )
}

function Perimeter({ events, close }) {
  const [confirm, setConfirm] = useState(false)
  const rows = events.filter((e) => cameraFor(e) === fenceCam)
  const prior = rows.find((e) => e.id === 'EV-1214-034')
  return (
    <Modal
      title="周界巡查 · 北侧周界 03"
      icon="Fence"
      width={640}
      onClose={close}
      foot={
        <>
          <button className="btn" onClick={confirm ? () => setConfirm(false) : close}>
            {confirm ? '取消' : '关闭'}
          </button>
          {prior ? (
            <button className="btn pri" onClick={() => go('#/events/' + prior.id)}>
              查看预案记录
            </button>
          ) : confirm ? (
            <button className="btn pri" onClick={() => go('#/events/' + actions.inject('fence'))}>
              确认推演
            </button>
          ) : (
            <button className="btn pri" onClick={() => setConfirm(true)}>
              预案推演
            </button>
          )}
        </>
      }
    >
      {confirm ? (
        <div>将在事件中心创建「周界攀爬翻越」预案推演记录，仅用于流程核对，不会向现场设备发送指令。</div>
      ) : (
        <>
          <CameraView cam={fenceCam} height={250} preview />
          <div className="sec-t">当日周界事件</div>
          {rows.map((e) => (
            <button className="btn sm" key={e.id} onClick={() => go('#/events/' + e.id)}>
              {e.time}　{e.title}　{e.archived ? '已归档' : '查看事件'}
            </button>
          ))}
        </>
      )}
    </Modal>
  )
}

export default function Security() {
  const s = useStore()
  const sec = useTick(1000)
  const securityEvents = useMemo(() => s.events.filter(category), [s.events])
  const closed = securityEvents.filter((e) => e.archived).length
  const act = s.events.filter((e) => !e.archived && e.step < 4)
  const [perimeter, setPerimeter] = useState(false)
  const [detail, setDetail] = useState(null)
  const access = accessAt(s.access?.extras || [], sec)
  const records = useMemo(() => buildRecords(access.recs, securityEvents), [access.recs, securityEvents])
  const [big, setBig] = useState(null)
  const alertCam = (id) =>
    act.some((e) => e.loc?.cam === id) || (id === 'CAM-P1-01' && act.some((e) => e.id === 'EV-1214-031'))
  const [allRec, setAllRec] = useState(false)
  const feed = records.slice(0, 30)
  const enabled = ALGOS.filter(([name]) => s.algos?.[name] ?? true).length
  return (
    <div className="page" style={{ height: '100%', gridTemplateRows: 'auto minmax(490px, 1fr)' }}>
      <div className="kpis">
        <Kpi
          icon="Video"
          grad="linear-gradient(135deg,#a48bff,#6b5ce7)"
          label="智能视频"
          value="186"
          unit="路"
          sub="5 段录像 · 4 张巡检抓拍"
        />
        <Kpi
          icon="ScanEye"
          grad="linear-gradient(135deg,#6aa8ff,#3c6fe8)"
          label="AI 识别算法"
          value="32"
          unit="类"
          sub={`重点策略已启用 ${enabled} / ${ALGOS.length} 项`}
        />
        <Kpi
          icon="ShieldAlert"
          grad="linear-gradient(135deg,#ff8a7a,#e5484d)"
          label="今日 AI 安防告警"
          value={securityEvents.length}
          unit="起"
          sub={`待处理 ${securityEvents.length - closed} 起`}
        />
        <Kpi
          icon="Target"
          grad="linear-gradient(135deg,#3fd3a0,#0a9f7c)"
          label="告警闭环率"
          value={securityEvents.length ? ((closed * 100) / securityEvents.length).toFixed(1) : '—'}
          unit="%"
          sub={`已归档 ${closed} 起 · 共 ${securityEvents.length} 起`}
        />
        <Kpi
          icon="Fence"
          grad="linear-gradient(135deg,#3fd3c0,#0a8f80)"
          label="周界防区"
          value="24"
          unit="个"
          sub="振动光纤 · 视频巡查"
          onClick={() => setPerimeter(true)}
        />
        <Kpi
          icon="Footprints"
          grad="linear-gradient(135deg,#ffc96b,#f59e0b)"
          label="今日识别记录"
          value={records.length.toLocaleString()}
          unit="条"
          sub="通行识别与安防告警"
          onClick={() => setAllRec(true)}
        />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 360px', gap: 14, minHeight: 0 }}>
        <Card
          title="AI 视频墙"
          sub="固定机位 · 巡检抓拍"
          id="sec-wall"
          right={
            <>
              <button className="btn sm" onClick={() => setPerimeter(true)}>
                <Icon name="Fence" size={13} />
                周界巡查
              </button>
              <AiBadge>人车检测</AiBadge>
            </>
          }
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3,1fr)',
              gridTemplateRows: 'repeat(3,1fr)',
              gap: 8,
              height: '100%',
            }}
          >
            {monitoringWall.map((camera) => {
              const warning = alertCam(camera.id)
              return (
                <CameraView
                  key={camera.id}
                  cam={camera}
                  alert={warning}
                  preview
                  onPreview={setBig}
                  style={{ outline: warning ? '2px solid #e5484d' : 'none' }}
                />
              )
            })}
          </div>
        </Card>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0 }}>
          <Card
            title="AI 算法仓"
            right={
              <span className="muted" style={{ fontSize: 12 }}>
                关注阈值
              </span>
            }
            bodyStyle={{ overflow: 'auto' }}
          >
            {ALGOS.map(([n, d, acc]) => {
              const on = s.algos?.[n] ?? true
              return (
                <div
                  key={n}
                  style={{ padding: '6px 0', borderBottom: '1px dashed var(--line)', opacity: on ? 1 : 0.5 }}
                >
                  <div className="row" style={{ fontSize: 13 }}>
                    <b className="grow">{n}</b>
                    <span className="num" style={{ color: 'var(--sg-600)', fontWeight: 700 }}>
                      {acc}%
                    </span>
                    <Switch on={on} onChange={(v) => actions.algo(n, v)} />
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="muted" style={{ fontSize: 11.5, width: 110 }}>
                      {d}
                    </span>
                    <div className="grow">
                      <Bar v={acc} />
                    </div>
                  </div>
                </div>
              )
            })}
          </Card>
          <Card
            title="最新识别记录"
            sub={fmtTime(sec)}
            style={{ flex: '1 0 clamp(170px, 23vh, 240px)' }}
            right={
              <button className="link" onClick={() => setAllRec(true)}>
                查看全部 <Icon name="ChevronRight" size={14} />
              </button>
            }
            bodyStyle={{ paddingTop: 2, overflow: 'auto' }}
          >
            {feed.map((f, i) => (
              <div
                key={f.i}
                className={'row hovrow' + (i === 0 ? ' newrow' : '')}
                onClick={() => setDetail(f)}
                style={{ fontSize: 12, padding: '4px 0', borderBottom: '1px dashed var(--line2)', cursor: 'pointer' }}
              >
                <span className="num muted" style={{ width: 56 }}>
                  {fmtTime(f.t)}
                </span>
                <span
                  title={f.r}
                  className="grow"
                  style={{
                    color: f.warn ? '#d9731a' : undefined,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {f.r}
                </span>
                <span
                  className="muted"
                  style={{
                    fontSize: 11,
                    maxWidth: 90,
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {f.place}
                </span>
                <span className="num" style={{ color: 'var(--sg-600)', width: 42, textAlign: 'right' }}>
                  {f.act}
                </span>
              </div>
            ))}
          </Card>
        </div>
      </div>
      {detail && <RecordDetail snap={detail} onClose={() => setDetail(null)} />}
      {perimeter && <Perimeter events={securityEvents} close={() => setPerimeter(false)} />}
      {allRec && <RecogModal rows={records} now={sec} onClose={() => setAllRec(false)} />}
      {big && <ParkPlayer cam={big} close={() => setBig(null)} />}
    </div>
  )
}
