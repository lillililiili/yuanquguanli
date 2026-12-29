import { useState, useMemo, useEffect, useRef } from 'react'
import Icon from './Icon'
import { footage } from '../data/footage'
import CameraView, { parkCamForDevice, ParkPlayer, captureFrame, videoPresets } from './CameraView'
import Chart, { C, grad } from './Chart'
import { Modal, downloadCSV } from './common'
import { DEVICE_TYPES, environmentReading } from '../data/park'
import { BATTERY_SOC, BATTERY_MWH, loadProfile } from '../data/energy'
import { useStore, actions, useTick, SIM_DATE, toast, bld, energyNow } from '../store'

const seriesNames = {
  ac: '空调功率（kW）',
  light: '照明功率（kW）',
  env: '环境温度（℃）',
  meter: '有功功率（kW）',
  tr: '负载率（%）',
  fan: '电流（A）',
  cab: '电流（A）',
  door: '通行次数',
  smoke: '烟雾浓度（dB/m）',
}

export default function FloorDevicePanel({ d, building, floor, getReadings }) {
  const sec = useTick(1000)
  const s = useStore()
  const t = DEVICE_TYPES[d.type]
  const c = s.ctl?.[d.id] || {}
  const westHvac = /^B1-F3-AC[1-6]$/.test(d.id)
  const highHvac = westHvac && s.events.some((e) => e.id === 'EV-1214-030' && !e.archived)
  const lightGroup = d.id === 'B4-F2-LIGHT1'
  const on = c.on ?? true,
    setT = Math.max(16, Math.min(30, c.set ?? (westHvac ? (highHvac ? 30 : 22) : 24))),
    dim = c.dim ?? (on ? (lightGroup ? (d.event ? 100 : 22) : 80) : 0)
  const [setDraft, setSetDraft] = useState(null)
  const target = setDraft ?? setT
  const [dimDraft, setDimDraft] = useState(null)
  const [modal, setModal] = useState(null)
  const [testing, setTesting] = useState(0)
  const videoRef = useRef(null)
  const [snapshot, setSnapshot] = useState('')
  const offline = d.st === 'offline'
  const fanRun = d.st === 'run' || (d.st !== 'normal' && c.run)
  const alarm = d.st === 'alarm' || d.st === 'warn' || d.st === 'fault' || (d.event && d.id === 'P1-FAN2' && !fanRun)
  const color = d.tone === 'warn' ? C.orange : offline || alarm ? C.red : C.sg2
  useEffect(() => {
    if (modal !== 'test') return
    const timers = [1, 2, 3, 4].map((step) => setTimeout(() => setTesting(step), step * 500))
    return () => timers.forEach((timer) => clearTimeout(timer))
  }, [modal])
  const park = energyNow(s, sec)
  const meter = d.type === 'meter' && getReadings(building, bld(building.id, s, sec))[floor - 1]
  const mainMeter = d.id === 'P1-MTR',
    hvacMeter = d.id === 'B1-F3-MTR'
  const bms = d.id === 'E1-BMS',
    pcs = d.id === 'E1-PCS'
  const canCrop = CSS.supports('object-view-box: inset(10%)')
  const preset = (canCrop && videoPresets[(c.preset || 1) - 1]) || videoPresets[0]
  const power = mainMeter ? park.load : hvacMeter ? (alarm ? 62 : 38) : meter?.kw
  const env = environmentReading(d.id, alarm)
  const base = bms
    ? BATTERY_SOC
    : pcs
      ? 0
      : ({
          ac: on ? (setT > 24 ? 1.8 : 1.2) : 0,
          light: +(dim * (lightGroup ? 0.032 : 0.004)).toFixed(2),
          smoke: alarm ? 0.08 : 0.02,
          env: env.temperature,
          meter: power,
          tr: alarm ? 86 : 54,
          fan: fanRun ? 6.8 : alarm ? 0 : 6.4,
          door: offline ? 0 : 12,
          cab: 0,
          cam: 1,
          ahu: 18,
        }[d.type] ?? 10)
  const metric = hvacMeter ? '空调分项功率（kW）' : seriesNames[d.type]
  // 设备档案不包含历史遥测。共用园区负荷曲线作为用能参考，避免把当前值复制为多条历史读数。
  const isPower = !bms && !pcs && ['ac', 'light', 'meter', 'tr'].includes(d.type)
  const minute = Math.floor(sec / 60)
  const series = useMemo(() => {
    const now = Date.parse(SIM_DATE + 'T00:00:00Z') + minute * 60000
    const load = loadProfile(minute / 60)
    return Array.from({ length: 24 }, (_, i) => {
      const m = minute - (23 - i) * 60
      const reference = loadProfile(((m + 1440) % 1440) / 60, m < 0 ? 1 : 0)
      const value =
        i === 23
          ? base
          : mainMeter
            ? reference
            : isPower
              ? +((base * reference) / Math.max(0.1, load)).toFixed(2)
              : null
      const date = new Date(now - (23 - i) * 3600000).toISOString().slice(0, 16).replace('T', ' ')
      return { date, value }
    })
  }, [minute, base, mainMeter, isPower])
  const values = series.map((x) => x.value)
  const opt = {
    animation: false,
    grid: { left: 36, right: 8, top: 12, bottom: 18 },
    tooltip: C.tip,
    xAxis: {
      type: 'category',
      ...C.axis,
      data: series.map((x) => x.date.slice(11)),
      axisLabel: { ...C.axis.axisLabel, interval: 6 },
    },
    yAxis: { type: 'value', scale: true, ...C.axis },
    series: [
      {
        type: 'line',
        name: metric,
        data: values,
        smooth: true,
        symbol: 'none',
        lineStyle: { color, width: 2 },
        areaStyle: { color: grad(color, 0.2) },
      },
    ],
  }
  const cam = d.type === 'cam' ? parkCamForDevice(d) : null
  const doorOpen = c.openUntil && c.openUntil > sec
  const props = {
    ac: [
      ['运行状态', on ? '制热运行' : '已关闭'],
      ['设定温度', setT + '℃'],
      ['回风温度', on ? (22.6 + (setT - 24) * 0.3).toFixed(1) + '℃' : '19.8℃'],
      ['风速', c.fan || '中速'],
      ['功率', base + ' kW'],
    ],
    light: [
      ['状态', dim > 0 ? '开启' : '关闭'],
      ['亮度', dim + '%'],
      ['照度', Math.round(dim * 5.2) + ' lx'],
      ['功率', base + ' kW'],
    ],
    smoke: [
      ['状态', d.assoc ? '未报警' : alarm ? '预警' : '正常'],
      ['烟雾浓度', alarm ? '0.08 dB/m' : '0.02 dB/m'],
      ['温度', alarm ? '31.4℃' : '22.1℃'],
      ['CO', alarm ? '18 ppm' : '2 ppm'],
    ],
    env: [
      ['温度', base + '℃'],
      ['湿度', env.humidity + '%RH'],
      ['CO₂', '520 ppm'],
      ['PM2.5', '18 μg/m³'],
    ],
    meter: bms
      ? [
          ['荷电状态', BATTERY_SOC + '%'],
          ['额定容量', BATTERY_MWH + ' MWh'],
          ['剩余电量', ((BATTERY_SOC * BATTERY_MWH) / 100).toFixed(2) + ' MWh'],
          ['工作模式', '待命'],
        ]
      : [
          [hvacMeter ? '空调分项功率' : '有功功率', base + ' kW'],
          [mainMeter ? '园区今日电量' : '楼层今日电量', (mainMeter ? park.kwh.toFixed(1) : meter?.kwh) + ' kWh'],
          ['功率因数', '0.96'],
          ['电压', '398 V'],
        ],
    ahu: [
      ['所在机房', d.room],
      ['设备编号', d.id],
      ['关联区域', '研发中心 3–5 层'],
      ['维护状态', d.event ? '待跟进维护工单' : s.events.some(e => e.id === 'EV-1214-033' && e.archived) ? '已完成维护' : '建议复查进风过滤器'],
    ],
    tr: [
      ['负载率', base + '%'],
      ['绕组温度', alarm ? '92℃' : d.id === 'P1-TR2' ? '78℃' : '71℃'],
      ['容量', '1250 kVA'],
      ['运行', alarm ? '高负载' : '正常'],
    ],
    fan: [
      ['运行状态', fanRun ? '强排运行' : alarm ? '停转' : '运行'],
      ['电流', fanRun ? '6.8 A' : alarm ? '0.0 A' : '6.4 A'],
      ['风量', fanRun ? '4800 m³/h' : alarm ? '0 m³/h' : '3600 m³/h'],
    ],
    door: [
      ['状态', offline || alarm ? '离线' : doorOpen ? '开门计时中' : c.mode === '常闭' ? '常闭' : '在线'],
      ['临时开门次数', (c.opens || 0) + ' 次'],
      ['识别方式', '人脸 + 刷卡'],
    ],
    cab: pcs
      ? [
          ['额定功率', '500 kW'],
          ['放电功率', '0 kW'],
          ['工作模式', '待命'],
          ['荷电状态', BATTERY_SOC + '%'],
        ]
      : [
          ['所在区域', d.room],
          ['柜体名称', d.name],
          ['电流', '暂无测量记录'],
          ['开关位置', '待现场核实'],
        ],
    cam: [
      ['状态', offline ? '离线' : d.statusText],
      ['影像类型', footage(cam?.scene).still ? '巡检抓拍' : '固定机位回放'],
      ['回放视角', preset.name],
      ['点位策略', cam?.algo?.join(' / ') || '烟火 / 离岗 / 入侵'],
    ],
  }[d.type] || [['状态', '正常']]
  const title = d.id.startsWith('E1-') || d.id.startsWith('P1-HV') ? d.room : t.name
  const deviceLabel = d.name + '（' + d.id + '）'
  const logs = s.logs.filter((entry) => entry.text.includes(deviceLabel)).slice(0, 4)
  const tests = [
    ['设备档案', Boolean(d.id && d.name && t)],
    ['参数完整性', props.every(([, v]) => v != null && v !== '' && !/undefined|NaN|暂无测量记录|待现场核实/.test(v))],
    ['关联状态', !offline && !alarm && !d.event],
    ['用能曲线', !isPower || values.every((v) => Number.isFinite(v) && v >= 0)],
  ].filter(([name]) => name !== '用能曲线' || isPower)
  const passed = tests.every(([, ok]) => ok)
  const selfTest = () => {
    setTesting(0)
    setModal('test')
  }
  const exportData = () => {
    if (!isPower) {
      downloadCSV(d.id + '-参数快照.csv', [
        ['时间', '设备编号', ...props.map(([label]) => label)],
        [series.at(-1).date, d.id, ...props.map(([, value]) => value)],
      ])
      return
    }
    const headers = ['时间', '设备编号', metric, '数据口径']
    downloadCSV(d.id + '-24小时用能分析.csv', [
      headers,
      ...series.map(({ date, value }, i) => [
        date,
        d.id,
        value,
        mainMeter ? '园区负荷曲线' : i === 23 ? '当前参数' : '按园区负荷比例估算',
      ]),
    ])
  }
  const capture = () => {
    const video = videoRef.current
    if (!video || (!video.naturalWidth && !(video.readyState >= 2))) return toast('视频尚未加载，请稍后再抓拍')
    try {
      setSnapshot(captureFrame(video, preset))
      setModal('snap')
    } catch {
      toast('当前浏览器不允许抓拍此片段')
    }
  }
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="row">
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            background: color + '18',
            color: color,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Icon name={d.icon} size={20} />
        </div>
        <div className="grow">
          <b>{d.name}</b>
          <div className="muted" style={{ fontSize: 12 }}>
            {title} · {d.id}
          </div>
        </div>
        <span className={'tag ' + (d.tone === 'warn' ? 'orange' : offline || alarm ? 'red' : 'green')}>
          {d.statusText}
        </span>
      </div>
      {cam ? (
        <div style={{ height: 200, marginTop: 12 }}>
          <CameraView
            cam={cam}
            videoRef={videoRef}
            preview
            onPreview={() => setModal('player')}
            label={cam.name + ' · ' + preset.name}
            view={preset}
          />
        </div>
      ) : isPower ? (
        <div style={{ marginTop: 12 }}>
          <div className="muted" style={{ fontSize: 12 }}>
            {metric} · 近 24 小时{mainMeter ? '' : '参考曲线'}
          </div>
          <div style={{ height: 108 }}>
            <Chart option={opt} />
          </div>
          {!mainMeter && (
            <div className="muted" style={{ fontSize: 11 }}>
              按当前设备参数与园区负荷曲线估算
            </div>
          )}
        </div>
      ) : (
        <div style={{ marginTop: 12, fontSize: 12 }} className="muted">
          {offline ? '最后记录 ' + (d.event?.time || '待核查') : '参数快照 ' + series.at(-1).date}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
        {props.map(([k, v]) => (
          <div key={k} style={{ background: '#f6f9f8', borderRadius: 6, padding: '6px 10px' }}>
            <div className="muted" style={{ fontSize: 11.5 }}>
              {k}
            </div>
            <b className="num">{v}</b>
          </div>
        ))}
      </div>
      <div className="sec-t">
        <Icon name="SlidersHorizontal" size={15} />
        设备操作
        {!cam && (
          <span className="muted" style={{ fontWeight: 400, fontSize: 11 }}>
            参数仅保存在工作区
          </span>
        )}
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {d.type === 'ac' && (
          <>
            <button
              className="btn sm"
              onClick={() => actions.ctl(d.id, { on: !on }, `${deviceLabel} 已${on ? '关闭' : '开启'}`)}
            >
              {on ? '关闭' : '开启'}
            </button>
            <button
              className="btn sm"
              disabled={!on || target <= 16}
              aria-label="降低温度"
              onClick={() => setSetDraft(target - 1)}
            >
              －
            </button>
            <b className="num">{target}℃</b>
            <button
              className="btn sm"
              disabled={!on || target >= 30}
              aria-label="提高温度"
              onClick={() => setSetDraft(target + 1)}
            >
              ＋
            </button>
            <select
              aria-label="空调风速"
              className="btn sm"
              value={c.fan || '中速'}
              disabled={!on}
              onChange={(e) => actions.ctl(d.id, { fan: e.target.value }, `${deviceLabel} 风速调为${e.target.value}`)}
            >
              {['低速', '中速', '高速', '自动'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <button
              className="btn sm pri"
              disabled={!on}
              onClick={() => {
                actions.ctl(d.id, { set: target }, `${deviceLabel} 温度设定已保存 ${target}℃`)
                setSetDraft(null)
              }}
            >
              保存
            </button>
          </>
        )}
        {d.type === 'light' && (
          <>
            <button
              className="btn sm"
              onClick={() => {
                setDimDraft(null)
                actions.ctl(
                  d.id,
                  { dim: dim > 0 ? 0 : 80, on: dim === 0 },
                  `${deviceLabel} 已${dim > 0 ? '关灯' : '开灯'}`,
                )
              }}
            >
              {dim > 0 ? '关灯' : '开灯'}
            </button>
            <input
              aria-label="灯光亮度"
              type="range"
              min="0"
              max="100"
              value={dimDraft ?? dim}
              onChange={(e) => setDimDraft(+e.target.value)}
              style={{ flex: 1, accentColor: '#0a8f80' }}
            />
            <b className="num">{dimDraft ?? dim}%</b>
            <button
              className="btn sm pri"
              onClick={() => {
                actions.ctl(
                  d.id,
                  { dim: dimDraft ?? dim, on: (dimDraft ?? dim) > 0 },
                  `${deviceLabel} 调光 ${dimDraft ?? dim}% 已保存`,
                )
                setDimDraft(null)
              }}
            >
              保存
            </button>
          </>
        )}
        {d.type === 'door' && (
          <>
            <button
              className="btn sm pri"
              disabled={offline || alarm || c.mode === '常闭'}
              onClick={() =>
                actions.ctl(d.id, { openUntil: sec + 5, opens: (c.opens || 0) + 1 }, `${deviceLabel} 临时开门设置 · 5 秒`)
              }
            >
              临时开门
            </button>
            <button
              className="btn sm"
              disabled={offline}
              onClick={() =>
                actions.ctl(
                  d.id,
                  { openUntil: 0, mode: c.mode === '常闭' ? '正常' : '常闭' },
                  `${deviceLabel} 切换为${c.mode === '常闭' ? '正常通行' : '常闭'}模式`,
                )
              }
            >
              {c.mode === '常闭' ? '恢复正常' : '设为常闭'}
            </button>
          </>
        )}
        {d.type === 'fan' && (
          <button
            className="btn sm pri"
            onClick={() => {
              actions.setDevice(d.id, fanRun ? 'normal' : 'run')
              actions.ctl(d.id, { run: !fanRun }, `${deviceLabel} ${fanRun ? '恢复常规运行' : '启动强排'}`)
            }}
          >
            {fanRun ? '恢复常规' : '启动强排'}
          </button>
        )}
        {cam && (
          <>
            <button
              className="btn sm"
              disabled={!canCrop}
              title={canCrop ? '切换录像裁剪区域' : '请使用支持画面裁切的新版浏览器'}
              onClick={() =>
                actions.ctl(
                  d.id,
                  { preset: ((c.preset || 1) % 4) + 1 },
                  deviceLabel + ' 回放视角已切换至' + videoPresets[(c.preset || 1) % 4].name,
                )
              }
            >
              切换视角
            </button>
            <button className="btn sm" onClick={capture}>
              抓拍详情
            </button>
            <button className="btn sm pri" onClick={() => setModal('player')}>
              放大与抓拍
            </button>
          </>
        )}
        {['smoke', 'env', 'meter', 'tr', 'cab', 'ac', 'light', 'ahu'].includes(d.type) && (
          <>
            <button className="btn sm" onClick={selfTest}>
              设备自检
            </button>
            <button
              className="btn sm"
              onClick={exportData}
              title={isPower ? '导出当前曲线及数据口径' : '导出当前设备参数'}
            >
              导出数据
            </button>
          </>
        )}
      </div>
      {offline && <div className="fl-reason">设备离线，暂时无法调整配置。</div>}
      {d.type === 'door' && !offline && c.mode === '常闭' && (
        <div className="fl-reason">当前为常闭模式，恢复正常通行后可设置临时开门。</div>
      )}
      {cam && <div className="fl-reason">视角切换仅调整回放画面。</div>}
      {modal === 'player' && cam && <ParkPlayer cam={cam} preset={preset} close={() => setModal(null)} />}
      {logs.length > 0 && (
        <>
          <div className="sec-t">
            <Icon name="History" size={15} />
            最近操作
          </div>
          {logs.map((l, i) => (
            <div key={i} style={{ fontSize: 12 }}>
              <span className="num" style={{ color: 'var(--sg-600)' }}>
                {l.time}
              </span>{' '}
              {l.text.replace(/（([^）]+)）.*预置位 (\d+)$/, '（$1）切换回放视角 $2')}
            </div>
          ))}
        </>
      )}
      {modal === 'test' && (
        <Modal
          title={`设备自检 · ${d.name}`}
          icon="Stethoscope"
          onClose={() => setModal(null)}
          foot={
            <button className="btn pri" onClick={() => setModal(null)}>
              完成
            </button>
          }
        >
          {tests.map(([x, ok], i) => (
            <div key={x} className="row" style={{ padding: '8px 0', borderBottom: '1px dashed var(--line)' }}>
              {testing > i ? (
                <Icon name={ok ? 'CircleCheck' : 'TriangleAlert'} size={17} color={ok ? '#0a8f80' : '#e5484d'} />
              ) : (
                <span className="thinking">
                  <i />
                  <i />
                  <i />
                </span>
              )}
              <span className="grow">{x}</span>
              <span className="muted">{testing > i ? (ok ? '通过' : '待核查') : '检测中'}</span>
            </div>
          ))}
          {testing >= tests.length && (
            <div style={{ marginTop: 12, fontSize: 13, color: !passed ? '#e5484d' : 'var(--sg-600)' }}>
              {passed ? '设备档案与参数校验通过。' : '发现待核查项，请查看关联记录。'}
            </div>
          )}
        </Modal>
      )}
      {modal === 'snap' && cam && (
        <Modal
          title={`抓拍详情 · ${cam.name}`}
          icon="ScanEye"
          width={760}
          onClose={() => setModal(null)}
          foot={
            <button className="btn pri" onClick={() => setModal(null)}>
              关闭
            </button>
          }
        >
          <img
            style={{ width: '100%', maxHeight: '45vh', objectFit: 'contain' }}
            src={snapshot.image}
            alt="回放画面抓拍"
          />
          <a className="btn sm" href={snapshot.image} download={d.id + '-抓拍-' + snapshot.time + 's.jpg'}>
            保存抓拍
          </a>
          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            {[
              snapshot.size + ' px',
              '回放 ' + snapshot.time + ' 秒',
              '平均亮度 ' + snapshot.brightness + ' / 255',
              '亮度标准差 ' + snapshot.contrast,
            ].map((x) => (
              <span key={x} className="chip">
                {x}
              </span>
            ))}
          </div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
            仅统计当前抓拍帧的画面参数。
          </div>
        </Modal>
      )}
    </div>
  )
}
