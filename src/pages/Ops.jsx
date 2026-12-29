import { useMemo, useState } from 'react'
import {
  Card,
  Kpi,
  Modal,
  Seg,
  usePaged,
  Pager,
  SearchBox,
  Sel,
  Loading,
  Empty,
  FilterBar,
  downloadCSV,
} from '../components/common'
import { currentDevices } from '../data/history'
import EquipmentMonitor from '../components/EquipmentMonitor'
import { equipmentGroups } from '../data/equipment'
import Icon from '../components/Icon'
import { useStore, useTick, kpis, actions, go, toast } from '../store'
import WorkOrders, { MaintenanceTeam, equipmentOrders, todaySummary } from '../components/WorkOrders'

const SUBS = [
  ['楼宇自控 BA', 'BACnet / Modbus', 412],
  ['安防视频', 'RTSP / GB28181', 186],
  ['消防系统', 'Modbus / OPC', 2416],
  ['停车管理', 'RESTful API', 480],
  ['能耗监测', 'Modbus / OPC', 236],
  ['电力监控', '安全接入区', 58],
  ['门禁道闸', 'SDK / HTTP', 64],
]

const DEV_STATUS = { 在线: 'green', 离线: 'red', 维修中: 'orange', 告警: 'red' }
function DeviceTable({ all, onCreate }) {
  const [ty, setTy] = useState('全部类型')
  const [bd, setBd] = useState('全部位置')
  const [st, setSt] = useState('全部状态')
  const [q, setQ] = useState('')
  const list = all.filter(
    (d) =>
      (ty === '全部类型' || d.name === ty) &&
      (bd === '全部位置' || d.building === bd) &&
      (st === '全部状态' || d.status === st) &&
      (!q || (d.id + (d.pointId || '') + (d.target || '') + d.model + d.name).toLowerCase().includes(q.trim().toLowerCase())),
  )
  const pg = usePaged(list, 8)
  const [det, setDet] = useState(null)
  return (
    <>
      <FilterBar
        right={
          <button
            className="btn sm"
            onClick={() => {
              downloadCSV('设备台账.csv', [
                ['设备编号', '名称', '型号', '位置', '楼层', '状态', '投运', '最近维保', '健康度', '关联点位', '关联设备'],
                ...list.map((d) => [
                  d.id,
                  d.name,
                  d.model,
                  d.building,
                  d.floor,
                  d.status,
                  d.installed,
                  d.maint,
                  d.health ?? '',
                  d.pointId || '',
                  d.target || '',
                ]),
              ])
              toast(`已导出 ${list.length} 台设备`, 'success')
            }}
          >
            <Icon name="Download" size={13} />
            导出
          </button>
        }
      >
        <Sel
          value={ty}
          onChange={(v) => {
            setTy(v)
            pg.reset()
          }}
          items={['全部类型', ...new Set(all.map((d) => d.name))]}
        />
        <Sel
          value={bd}
          onChange={(v) => {
            setBd(v)
            pg.reset()
          }}
          items={['全部位置', ...new Set(all.map((d) => d.building))]}
        />
        <Sel
          value={st}
          onChange={(v) => {
            setSt(v)
            pg.reset()
          }}
          items={['全部状态', '在线', '离线', '告警', '维修中']}
        />
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v)
            pg.reset()
          }}
          placeholder="编号 / 型号"
          width={160}
        />
      </FilterBar>
      <Loading on={pg.loading}>
        <table className="tbl dense">
          <thead>
            <tr>
              <th>资产编号</th>
              <th>名称</th>
              <th>型号</th>
              <th>位置</th>
              <th>状态</th>
              <th>投运</th>
              <th>最近维保</th>
              <th>健康度</th>
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((d) => (
              <tr key={d.id} className="hov" onClick={() => setDet(d)}>
                <td className="num">
                  {d.id}
                  {d.pointId && <div className="muted" style={{ fontSize: 12 }}>点位 {d.pointId}</div>}
                </td>
                <td>{d.name}{d.target && <div className="muted">{d.target}</div>}</td>
                <td className="muted">{d.model}</td>
                <td>
                  {d.building}
                  {d.floor !== '—' ? ' · ' + d.floor : ''}
                </td>
                <td>
                  <span className={'tag ' + DEV_STATUS[d.status]}>{d.status}</span>
                </td>
                <td className="num">{d.installed}</td>
                <td className="num">{d.maint}</td>
                <td
                  className="num"
                  style={{ color: d.health == null ? 'var(--t3)' : d.health < 85 ? '#d9731a' : 'var(--sg-600)' }}
                >
                  {d.health ?? '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <Empty text="没有符合条件的设备" />}
      </Loading>
      <Pager pg={pg} sizes={[8, 20, 50, 100]} />
      {det && (
        <Modal
          title={`设备档案 · ${det.id}`}
          icon="Server"
          width={560}
          onClose={() => setDet(null)}
          foot={
            <>
              <button className="btn" onClick={() => setDet(null)}>
                关闭
              </button>
              <button
                className="btn"
                onClick={() => {
                  const warning = det.status !== '在线' || det.health < 85
                  toast(`${det.pointId || det.id} · ${det.status} · ${det.health == null ? '暂无健康评分，请核查通信' : '健康度 ' + det.health + ' 分'}`, warning ? 'info' : 'success')
                }}
              >
                检查状态
              </button>
              <button
                className="btn pri"
                onClick={() => {
                  setDet(null)
                  onCreate(det)
                }}
              >
                创建维保工单
              </button>
            </>
          }
        >
          <div className="kv" style={{ gap: '10px 16px', fontSize: 13.5 }}>
            <span>名称</span>
            <span>{det.name}</span>
            <span>型号</span>
            <span>{det.model}</span>
            <span>位置</span>
            <span>
              {det.building} {det.floor}
            </span>
            <span>状态</span>
            <span>{det.status}</span>
            <span>通信协议</span>
            <span>
              {
                {
                  CAM: 'GB28181 / RTSP',
                  ACS: 'SDK / HTTP',
                  MTR: 'Modbus-RTU',
                  FCU: 'BACnet/IP',
                  LGT: 'KNX',
                  ENV: 'Modbus-TCP',
                  AHU: 'BACnet/IP',
                  TR: 'IEC 104（安全接入区）',
                  HV: 'IEC 104（安全接入区）',
                  BMS: 'Modbus-TCP',
                  PCS: 'Modbus-TCP',
                  FAN: 'Modbus-TCP',
                  LV: 'IEC 104（安全接入区）',
                }[det.code] || '未登记'
              }
            </span>
            <span>投运日期</span>
            <span className="num">{det.installed}</span>
            <span>最近维保</span>
            <span className="num">{det.maint}</span>
            <span>健康度</span>
            <span className="num">{det.health ?? '—（离线）'}</span>
            {det.target && <><span>关联设备</span><span>{det.target}</span></>}
            {det.pointId && <><span>关联点位</span><span className="num">{det.pointId}</span></>}
            {det.lastReported && <><span>离线记录</span><span className="num">{det.lastReported}</span></>}
          </div>
        </Modal>
      )}
    </>
  )
}

export default function Ops({ params = [] }) {
  const s = useStore()
  const sec = useTick(3000)
  const k = kpis(s, sec)
  const [sub, setSub] = useState(null)
  const ahuEv = s.events.find((e) => e.id === 'EV-1214-033')
  const orders = useMemo(() => equipmentOrders(s.events, s.maintenanceOrders), [s.events, s.maintenanceOrders])
  const { today, completed, average } = todaySummary(orders)
  const screenPV = params[0] === 'PV-01' || params[0] === 'PV-02'
  const [selectedId, setSelectedId] = useState(() => params[0] === 'AHU-3' || screenPV ? null : params[0] || null)
  const [otab, setOtab] = useState('wo')
  const openOrder = (id) => {
    setOtab('wo')
    setSelectedId(id)
  }
  const viewPrediction = () => {
    if (ahuEv) {
      openOrder(orders.find((order) => order.src === ahuEv.id).id)
      return
    }
    const id = actions.inject('ahu')
    actions.runLink(id, 'order')
    go('#/events/' + id)
  }
  const ledger = useMemo(() => currentDevices(s), [s.events, s.devices, s.maintenanceOrders])
  const groups = useMemo(() => equipmentGroups(ledger, s.events), [ledger, s.events])
  const monitored = groups.flatMap(g => g.items)
  const watch = monitored.filter(d => d.warning)
  const create = (item) => {
    const row = item.row
    const active = orders.find(o => o.deviceId === row.id && !o.finished)
    if (active) return openOrder(active.id)
    const readings = item.metrics.map(m => m.label + ' ' + m.value + ' ' + m.unit).join('，')
    const device = { ...row, name: item.title, inspection: { readings, finding: item.result, next: item.next } }
    openOrder(actions.createMaintenance(device))
  }
  const hl = ledger.filter((d) => d.health != null),
    health = (hl.reduce((a, d) => a + d.health, 0) / hl.length).toFixed(1)
  return (
    <div className="page ops-page" style={{ gridTemplateRows: 'auto clamp(376px, 39vh, 435px) auto' }}>
      <div className="kpis">
        <Kpi
          icon="Server"
          grad="linear-gradient(135deg,#3fd3c0,#0a8f80)"
          label="接入设备"
          value={ledger.length.toLocaleString()}
          unit="台"
          sub={`在线率 ${k.online}%`}
          onClick={() => setOtab('dev')}
        />
        <Kpi
          icon="HeartPulse"
          grad="linear-gradient(135deg,#3fd3a0,#0a9f7c)"
          label="设备健康指数"
          value={health}
          unit="分"
          sub={`${hl.filter((d) => d.health < 85).length} 台低于 85 分`}
          onClick={() => setOtab('dev')}
        />
        <Kpi
          icon="ClipboardList"
          grad="linear-gradient(135deg,#6aa8ff,#3c6fe8)"
          label="今日设备工单"
          value={today.length}
          unit="单"
          sub={`已闭环 ${completed} 单`}
          detail={{ rows: [['已闭环', completed + ' 单'], ['处理中', today.filter(o => !o.finished).length + ' 单'], ['已关闭', today.filter(o => o.closed).length + ' 单']], note: '按创建日期统计设备检修、维保和巡检任务。' }}
        />
        <Kpi
          icon="ScanLine"
          grad="linear-gradient(135deg,#5cc6ff,#2f86e8)"
          label="重点监测"
          value={monitored.length}
          unit="台"
          sub={groups.length + ' 类重点设备'}
          detail={{ rows: groups.map(g => [g.name, g.items.length + ' 台']), note: '按重点监测对象统计。光伏和充电设施通过关联智能电表纳入监测，不重复增加接入总数。' }}
        />
        <Kpi
          icon="ClipboardCheck"
          grad="linear-gradient(135deg,#a48bff,#6b5ce7)"
          label="待核查设备"
          value={watch.length}
          unit="台"
          sub="重点设备读数偏离"
          detail={{ rows: watch.map(item => [item.title, item.result]), note: '仅统计重点监测范围内读数偏离参考范围的设备，每台只计一次。' }}
        />
        <Kpi
          icon="Clock"
          grad="linear-gradient(135deg,#ffc96b,#f59e0b)"
          label="平均闭环用时"
          value={average}
          unit="分钟"
          sub="今日已闭环工单"
          detail={{ rows: today.filter(item => item.done).map(item => [item.id, item.minutes + ' 分钟']), note: '按已闭环的设备工单计算，排除未完成及已关闭工单。' }}
        />
      </div>
      <EquipmentMonitor
        key={s.inDemo ? 'guide' : 'normal'}
        initial={params[0] === 'AHU-3' || screenPV ? params[0] : 'P1-TR2'}
        groups={groups}
        orders={orders}
        onOrder={create}
        onPredict={viewPrediction}
      />
      <div className="wo-row">
        <Card
          className="wo-panel"
          title={otab === 'wo' ? '工单中心' : '设备台账'}
          sub={otab === 'wo' ? '设备检修与维护' : '1,278 台接入设备全生命周期管理'}
          right={
            <>
            {otab === 'dev' && <button type="button" className="btn sm" onClick={() => setSub(SUBS[0])}>
              <Icon name="Network" size={14} /> 接入信息
            </button>}
            <Seg
              items={[
                ['wo', '工单'],
                ['dev', '设备台账'],
              ]}
              value={otab}
              onChange={setOtab}
            />
            </>
          }
        >
          {sub && (
            <Modal
              title="子系统接入信息"
              icon="Network"
              width={600}
              onClose={() => setSub(null)}
              foot={
                <>
                  <button className="btn" onClick={() => setSub(null)}>
                    关闭
                  </button>
                  <button
                    className="btn pri"
                    onClick={() => {
                      setSub(null)
                      const rows = [['系统', '接入协议', '配置点位'], [sub[0], sub[1], sub[2]]]
                      downloadCSV(sub[0] + '-接入信息.csv', rows)
                      toast('接入信息已导出', 'success')
                    }}
                  >
                    导出接入信息
                  </button>
                </>
              }
            >
              <div className="kv" style={{ gap: '10px 16px', fontSize: 13.5 }}>
                <span>子系统</span>
                <select aria-label="切换子系统" className="input" value={sub[0]} onChange={e => setSub(SUBS.find(x => x[0] === e.target.value))}>
                  {SUBS.map(([name]) => <option key={name}>{name}</option>)}
                </select>
                <span>接入协议</span>
                <span>{sub[1]}</span>
                <span>接入点位</span>
                <span className="num">{sub[2]}</span>
                {['安防视频','能耗监测','门禁道闸'].includes(sub[0]) && (() => {
                  const code = {'安防视频':'CAM','能耗监测':'MTR','门禁道闸':'ACS'}[sub[0]]
                  const rows = ledger.filter(d => d.code === code)
                  const online = rows.filter(d => d.status !== '离线').length
                  return <><span>在线设备</span><span className="num">{online} / {rows.length} 台 · {(online / rows.length * 100).toFixed(2)}%</span></>
                })()}
                <span>集成方式</span>
                <span>
                  {sub[0] === '停车管理'
                    ? 'API 对接'
                    : sub[0] === '电力监控'
                      ? '安全接入区单向传输'
                      : '边缘网关汇聚 → 统一物模型映射'}
                </span>
                <span>业务范围</span>
                <span>
                  {
                    {
                      '楼宇自控 BA': '启停风机、空调群控、照明联动',
                      安防视频: '查看录像、抓拍',
                      消防系统: '火警联动门禁释放、广播',
                      停车管理: '车位引导、违停提醒',
                      能耗监测: '分项计量、异常用能识别',
                      电力监控: '负荷监测、超限预警',
                      门禁道闸: '远程开门、常开常闭、权限下发',
                    }[sub[0]]
                  }
                </span>
              </div>
            </Modal>
          )}
          {otab === 'wo' ? (
            <WorkOrders orders={orders} selectedId={selectedId} onSelect={setSelectedId} />
          ) : (
            <DeviceTable all={ledger} onCreate={(device) => {
              const item = monitored.find(d => d.row.id === device.id)
              if (item?.id === 'AHU-3' && ahuEv && !ahuEv.archived) return viewPrediction()
              if (item && !device.target) return create(item)
              openOrder(actions.createMaintenance(device))
            }} />
          )}
        </Card>
        <MaintenanceTeam today={today} />
      </div>
    </div>
  )
}
