import frames from './detections.json'

// 每段录像每一帧对应一次离线推理，回放、切换监控点不增加推理次数。
const offlineCalls = Object.values(frames).reduce((total, rows) => total + rows.length, 0)

// 保留原始检测来源。按业务规则或台账生成的记录不能算作模型调用。
export function detectionFor(event) {
  const { source, metric, title, archived } = event
  const manual = source?.model === '设备在线监测'
  const label = archived ? '归档记录' : manual ? '设备上报' : '事件记录'
  const detail = metric
    ? [metric.label + ' ' + metric.value, metric.thr && (/^概率/.test(metric.thr) ? metric.thr : '参考值 ' + metric.thr)].filter(Boolean).join('，')
    : title + '，原始指标未留存'
  return { name: source?.model || '业务台账', source: label, detail }
}

export const detectors = [
  { id: 'dast', name: 'DAST-Mamba', role: '安防事件识别与定位', icon: 'ScanLine', path: 'events/EV-1214-029', entry: '查看事件', source: '事件记录' },
  { id: 'forecast', name: '分钟级负荷预测', role: '未来一小时峰值与用电趋势', icon: 'ChartSpline', path: 'energy', entry: '查看预测', source: '离线曲线' },
  { id: 'ahu', name: 'TCN-GRU', role: '空调机组故障诊断', icon: 'Fan', path: 'ops/AHU-3', entry: '查看诊断', source: '诊断记录' },
  { id: 'environment', name: '多模态环境感知', role: '配电房环境温升识别', icon: 'Thermometer', path: 'events/EV-1214-031', entry: '查看事件', source: '事件记录' },
  { id: 'energy', name: '能耗异常识别', role: '设备分项用能异常', icon: 'Zap', path: 'events/EV-1214-030', entry: '查看事件', source: '事件记录' },
  { id: 'fire', name: '多模态火灾预警', role: '烟感、温度与气体异常', icon: 'Flame', source: '预警记录' },
  { id: 'yolox', name: 'YOLOX', version: 'YOLOX-S', role: '录像中人员与车辆标注', icon: 'Cctv', path: 'security', entry: '查看录像', source: '离线检测', location: '本机离线处理', offlineCalls },
]
