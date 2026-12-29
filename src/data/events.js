// 事件库：活动事件 + 今日已归档事件 + 可注入的演示场景事件（全部为模拟数据）
export const STEPS = ['发现', '研判', '通知', '派单', '处置', '复核', '归档']
export const STEP_DESC = ['AI 主动发现异常', '多源数据智能研判', '分级预警通知', '智能派单', '现场处置', '处置结果复核', '归档']

const A = {
  id: 'EV-1214-031', title: '配电房环境温度过高', cat: '环境', level: '紧急', time: '14:28:36', place: '1号配电房 · 变压器室',
  loc: { b: 'P1', f: 1, dev: 'P1-ENV1', zoneTag: 'P1' }, relDevs: ['P1-FAN2', 'P1-TR2'],
  source: { model: '多模态环境感知模型', mode: 'AI主动发现', conf: 0.96 },
  metric: { label: '变压器室温度', value: '38.6℃', thr: '35℃' },
  analysis: {
    summary: '变压器室温度 38.6℃，15 分钟上升 5.2℃，已超过 35℃ 运行阈值。综合判断为“排风机 F-02 停转 + 2#变压器高负载”叠加所致。若不处置，预计 14:50 前后达到 42℃ 超温告警线，存在变压器降容运行风险。',
    causes: [
      { text: '排风机 F-02 运行电流 0A，判定停转', w: 52, src: '楼宇自控 BA' },
      { text: '2#变压器负载率 86%，绕组温度 92℃（较上周同期 +11℃）', w: 31, src: '电力监控' },
      { text: '综合办公楼空调负荷突增，2#变回路电流上升 18%', w: 12, src: '分钟级能耗模型' },
      { text: '室外温度 9℃，排除环境因素', w: 5, src: '气象数据' },
    ],
    impact: { text: '2#变压器供电区域：综合办公楼 1–6F、研发中心 A 区', people: 640, devices: 23, area: ['B1', 'B2', 'P1'] },
    risk: { level: '高', score: 86 },
    forecast: { label: '温度预测（不处置）', now: 38.6, values: [38.6, 39.4, 40.1, 40.9, 41.6, 42.3], unit: '℃', limit: 42 },
    suggestions: [
      '请值班电工核查备用排风机 F-01 的运行条件',
      '由电气负责人评估负荷调整方案，核对两台变压器的负荷余量',
      '派电气运维 15 分钟内到场检查 F-02 电机及控制回路',
      '持续关注绕组温度，异常升级时由值班长复核并上报',
    ],
    evidence: [
      { k: '温度 T-01', v: '38.6℃ ↑5.2℃/15min' }, { k: '湿度', v: '41%RH' }, { k: 'F-02 电流', v: '0.0 A' },
      { k: '2#变负载率', v: '86%' }, { k: '绕组温度', v: '92℃' }, { k: '视频点位', v: 'CAM-P1-01' },
    ],
    models: ['多模态环境感知', '分钟级负荷预测', '规则研判引擎', '园区大模型'],
    assignee: 'u1', assigneeWhy: '电气运维 · 距离 120m · 当前空闲 · 同类事件处置 14 次',
  },
  linkage: [
    { key: 'video', label: '查看配电房仪表抓拍', sys: '视频监控', result: '已查看 CAM-P1-01 仪表抓拍' },
    { key: 'fan', label: '核查备用排风机 F-01', sys: '楼宇自控 BA', result: '已登记强排需求，待值班电工确认' },
    { key: 'load', label: '登记变压器负荷调整需求', sys: '电力监控', result: '调整需求已登记，待电气负责人审核' },
    { key: 'notify', label: '登记电工值班提醒', sys: '融合通信', result: '已登记提醒对象和值班班组' },
  ],
  handleResult: '现场确认 F-02 排风机接触器线圈烧毁，已更换接触器并恢复运行，室温已回落至 31.2℃。',
  review: '温度 31.2℃ 低于阈值并稳定 10 分钟，2#变绕组温度 78℃，AI 确认风险解除。',
  knowledge: '复查同型号排风机，关注运行电流和启停异常。',
  effect: { minutes: 24, savedHours: 2.5 },
}

const B = {
  id: 'EV-1214-030', title: '空调分表负荷突增', cat: '能源', level: '重要', time: '14:26:12', place: '综合办公楼 · 3 层',
  loc: { b: 'B1', f: 3, dev: 'B1-F3-MTR', zoneTag: 'B1' },
  source: { model: '分钟级能耗异常识别', mode: 'AI主动发现', conf: 0.93 },
  metric: { label: '3F 空调分项功率', value: '62 kW', thr: '历史同期 38 kW' },
  analysis: {
    summary: '3 层空调分项功率 62kW，较历史同期偏离 +63%。数据显示西区 6 台风机盘管设定温度被调至 30℃，且 2 间会议室无人仍在制热，属于可避免的异常用能。',
    causes: [
      { text: '西区 6 台风机盘管设定温度 30℃（规范 20–24℃）', w: 58, src: '楼宇自控 BA' },
      { text: '两间会议室未预约，空调持续运行', w: 27, src: '会议系统 + 人员感知' },
      { text: '新风阀开度 100%，未随人数联动', w: 15, src: '楼宇自控 BA' },
    ],
    impact: { text: '综合办公楼 3 层，预计全天多耗电 146kWh，并抬高 2#变压器负载', people: 58, devices: 14, area: ['B1'] },
    risk: { level: '中', score: 58 },
    forecast: { label: '分项功率预测（不处置）', now: 62, values: [62, 63, 64, 64, 65, 65], unit: 'kW', limit: 50 },
    suggestions: ['下发空调群控策略：设定温度统一 22℃', '无人会议室联动关闭空调与照明', '新风阀按 CO₂ 浓度联动调节'],
    evidence: [{ k: '分项功率', v: '62 kW' }, { k: '同期均值', v: '38 kW' }, { k: '设定温度', v: '30℃ ×6' }, { k: 'CO₂', v: '520ppm' }],
    models: ['分钟级负荷预测', '能耗异常识别', '园区大模型'],
    assignee: 'u6', assigneeWhy: '物业主管 · 负责综合办公楼 · 在岗',
  },
  linkage: [
    { key: 'ac', label: '登记空调群控目标（22℃）', sys: '楼宇自控 BA', result: '群控范围为西区 6 台风机盘管，待物业确认' },
    { key: 'room', label: '核查空闲会议室用能', sys: '会议系统', result: '已登记两间会议室的空调及照明核查任务' },
    { key: 'notify', label: '登记楼层物业提醒', sys: '融合通信', result: '已登记提醒对象，物业主管赵敏' },
  ],
  handleResult: '物业已到场与员工沟通，恢复温度设定规范；张贴节能提示。',
  review: '3 层空调分项功率 41kW，回归同期水平。',
  knowledge: '建议按会议预约时段复核空调群控策略。',
  effect: { minutes: 18, savedKwh: 146 },
}

const C = {
  id: 'EV-1214-029', title: '消防通道占用', cat: '安防', level: '重要', time: '14:12:05', place: '停车场 · 东侧通道',
  loc: { b: 'PK', f: 0, dev: 'CAM-PK-07', zoneTag: 'PK', cam: 'CAM-PK-07' },
  source: { model: 'DAST-Mamba 安防事件识别', mode: 'AI视觉主动发现', conf: 0.97 },
  metric: { label: '占用时长', value: '18 分钟', thr: '≤5 分钟' },
  analysis: {
    summary: '东侧消防通道出现车辆占用预警，需现场确认。事件记录显示连续停留超过 5 分钟。',
    causes: [
      { text: '点位记录的持续停留时间已超过告警阈值', w: 70, src: 'DAST-Mamba' },
      { text: '车辆停留区域未划定停车位', w: 20, src: '智慧停车' },
      { text: '车辆通行记录需核查', w: 10, src: '门禁通行' },
    ],
    impact: { text: '东侧消防通道宽度不足 3.5m，消防车无法通过；影响配电房、储能站方向应急通道', people: 0, devices: 2, area: ['PK', 'P1', 'E1'] },
    risk: { level: '中', score: 64 },
    suggestions: ['核查停车登记，联系车主移车', '登记停车场广播需求提醒', '请安保人员到场核实占用情况', '核查通道恢复情况，登记处置结果'],
    evidence: [{ k: '点位', v: 'CAM-PK-07' }, { k: '置信度', v: '0.97' }, { k: '占用阈值', v: '5 分钟' }],
    models: ['DAST-Mamba', '人车档案关联', '园区大模型'],
    assignee: 'u3', assigneeWhy: '安保巡逻 · 当前位于停车场 · 距离 60m',
  },
  linkage: [
    { key: 'video', label: '查看通道录像', sys: '视频监控', result: '已打开 CAM-PK-07 录像' },
    { key: 'owner', label: '核对车辆登记信息', sys: '人车融合检索', result: '已登记车主信息核查任务' },
    { key: 'sms', label: '登记挪车提醒', sys: '融合通信', result: '已登记挪车提醒，待值班人员确认' },
    { key: 'broadcast', label: '登记停车场广播需求', sys: '公共广播', result: '已记录东侧通道广播需求' },
  ],
  handleResult: '车主到场移车，安保已口头提醒并登记。',
  review: '视频复核：东侧通道已清空，宽度恢复 4.2m。',
  knowledge: '将东侧通道列为停车场重点巡查区域。',
  effect: { minutes: 27 },
}

const D = {
  id: 'EV-1214-027', title: '门禁终端离线', cat: '设备', level: '一般', time: '13:58:47', place: '研发中心 · 一层东门',
  loc: { b: 'B2', f: 1, dev: 'B2-F1-DOOR1', zoneTag: 'B2' },
  source: { model: '设备在线监测', mode: '心跳检测', conf: 0.99 },
  metric: { label: '离线时长', value: '32 分钟', thr: '5 分钟' },
  analysis: {
    summary: '研发中心东门人脸门禁终端心跳中断。同一交换机下其他 7 台设备在线，判断为终端 PoE 供电或网口故障，非网络整体故障。',
    causes: [{ text: '终端心跳中断，同交换机设备正常', w: 75, src: '网管系统' }, { text: '交换机端口 PoE 功率异常波动', w: 25, src: '网管系统' }],
    impact: { text: '东门刷脸通行不可用，北门可正常通行，日均影响约 210 人次', people: 210, devices: 1, area: ['B2'] },
    risk: { level: '低', score: 32 },
    suggestions: ['东门切换为保安值守 + 远程开门', '派弱电维修检查 PoE 供电与网口', '通知研发中心员工临时从北门通行'],
    evidence: [{ k: 'IP', v: '10.12.3.41' }, { k: '端口', v: 'SW-B2-01 / G0/14' }],
    models: ['设备在线监测', '园区大模型'],
    assignee: 'u4', assigneeWhy: '安保值守 · 兼弱电巡检',
  },
  linkage: [
    { key: 'door', label: '申请东门人工值守', sys: '门禁系统', result: '已登记东门值守申请' },
    { key: 'notify', label: '登记员工通行提醒', sys: '信息发布', result: '已登记北门分流提示，待值班人员确认' },
  ],
  handleResult: '更换网线水晶头并重启 PoE 端口，终端恢复在线。',
  review: '终端心跳正常 10 分钟，刷脸通行 23 人次成功。',
  knowledge: '复查端口 G0/14 的网络连接和供电状态。',
  effect: { minutes: 41 },
}

const E = {
  id: 'EV-1214-025', title: '公共区域照明异常', cat: '能源', level: '一般', time: '13:42:18', place: '培训中心 · 2 层',
  loc: { b: 'B4', f: 2, dev: 'B4-F2-LIGHT1', zoneTag: 'B4' },
  source: { model: '能耗异常识别', mode: 'AI主动发现', conf: 0.9 },
  metric: { label: '照明负荷', value: '3.2 kW', thr: '非培训时段 ≤0.8 kW' },
  analysis: {
    summary: '培训中心 2 层今天没有实训安排，公共区和实训室的照明已连续开启 4 小时，当前无人使用。',
    causes: [{ text: '培训计划显示今天 2 层没有实训任务', w: 60, src: '培训管理' }, { text: '人员感知：2 层 0 人', w: 40, src: '视频人数统计' }],
    impact: { text: '每小时多耗电约 2.4kWh', people: 0, devices: 18, area: ['B4'] },
    risk: { level: '低', score: 20 },
    suggestions: ['照明降至 30% 值守亮度', '照明策略与培训计划联动'],
    evidence: [{ k: '照明负荷', v: '3.2kW' }, { k: '人数', v: '0' }],
    models: ['能耗异常识别', '园区大模型'],
    assignee: 'u6', assigneeWhy: '物业主管',
  },
  linkage: [{ key: 'light', label: '登记调光目标 30%', sys: '智能照明', result: '已登记调光目标，待物业核验实际亮度' }],
  handleResult: '照明策略已与培训计划联动。',
  review: '2 层照明负荷 0.7kW，符合空闲策略。',
  knowledge: '根据培训计划定期校对照明时段。',
  effect: { minutes: 12, savedKwh: 14 },
}

// —— 演示场景注入事件 ——
export const SCENARIO_EVENTS = {
  fire: {
    id: 'EV-1214-032', title: '火灾风险提前预警', cat: '消防', level: '紧急', place: '实验楼 · 4F 402 电气实验室',
    loc: { b: 'B3', f: 4, dev: 'B3-F4-SMOKE2', zoneTag: 'B3', cam: 'CAM-B3-41' },
    source: { model: '多模态火灾风险预警', mode: 'AI提前预警（烟感尚未报警）', conf: 0.91 },
    metric: { label: '热释放指数 HRI', value: '0.78', thr: '0.60' },
    analysis: {
      summary: '402 电气实验室多测点耦合异常：温度 30 分钟慢变上升 6.8℃，CO 18ppm 持续上升，红外热释电强度上升 2.3 倍，传统烟感尚未报警。热释放指数 0.78，判断为“设备过热阴燃早期”，较传统烟感预计提前 8–12 分钟。',
      causes: [
        { text: '温度偏离慢变基线 +6.8℃，波动分量持续为正', w: 38, src: '温度测点 ×3' },
        { text: 'CO 由 2ppm 升至 18ppm，CO₂ 同步上升', w: 30, src: '气体传感器' },
        { text: '红外热释电强度 2.3 倍，热源位于东北角试验箱', w: 24, src: '红外测点' },
        { text: '试验箱回路电流 14.2A，高于额定 10A', w: 8, src: '智能空开' },
      ],
      impact: { text: '实验楼 4 层，涉及 402 电气实验室及相邻区域', people: 23, devices: 31, area: ['B3'] },
      risk: { level: '高', score: 91 },
      forecast: { label: '热释放指数预测', now: 0.78, values: [0.78, 0.83, 0.88, 0.93, 0.97, 1.0], unit: '', limit: 0.9 },
      suggestions: ['联系现场人员核实试验箱状态', '联系消防值班人员及实验室负责人核查告警', '按现场应急预案核查通道及广播状态', '记录现场处置情况及复核结果'],
      evidence: [{ k: 'HRI', v: '0.78' }, { k: '温度', v: '31.4℃ ↑6.8' }, { k: 'CO', v: '18 ppm' }, { k: '烟感', v: '未报警' }, { k: '回路电流', v: '14.2A' }],
      models: ['多模态火灾预警', 'DAST-Mamba 烟火识别', '规则研判引擎', '园区大模型'],
      assignee: 'u5', assigneeWhy: '消防值班 · 持证 · 距离 260m',
    },
    linkage: [
      { key: 'video', label: '查看楼层点位参考影像', sys: '视频监控', result: '已打开 CAM-B3-41 参考影像' },
      { key: 'power', label: '登记 402 实验台电源核查', sys: '智能空开', result: '已登记回路核查任务，等待现场确认' },
      { key: 'door', label: '核查 4F 疏散通道状态', sys: '门禁系统', result: '已登记门禁核查任务' },
      { key: 'broadcast', label: '登记 4F 广播需求', sys: '公共广播', result: '已登记楼层广播需求' },
      { key: 'notify', label: '登记消防值班与实验室负责人提醒', sys: '融合通信', result: '已登记消防值班和实验室负责人为提醒对象' },
    ],
    handleResult: '老化试验箱温控继电器粘连导致持续加热，已断电并移出可燃物，箱体温度回落。未形成明火。',
    review: 'HRI 降至 0.21，CO 4ppm，视频无烟雾，确认风险解除。',
    knowledge: '安排同批次试验箱专项排查。',
    effect: { minutes: 19 },
  },
  ahu: {
    id: 'EV-1214-033', workOrderId: 'WO-1214-118', title: '空调机组故障预测', cat: '设备', level: '重要', place: '研发中心 · 3F 307 空调机房 AHU-3',
    loc: { b: 'B2', f: 3, dev: 'AHU-3', zoneTag: 'B2' },
    source: { model: 'TCN-GRU 空调故障诊断', mode: 'AI预测性诊断', conf: 0.93 },
    metric: { label: '诊断结果', value: '进风过滤器堵塞', thr: '概率 93%' },
    analysis: {
      summary: '研发中心 307 空调机房的 AHU-3 风机电流异常，进风过滤器疑似堵塞（概率 93%）。上次保养距今 214 天，已超过 180 天的维护周期，建议在预计的 9 天运行窗口内安排检修。',
      causes: [
        { text: '风机电流波形与过滤器堵塞时的特征相似', w: 62, src: 'TCN-GRU' },
        { text: '进风过滤器前后压差高于正常运行水平', w: 26, src: '楼宇自控 BA' },
        { text: '距上次保养 214 天，超出 180 天周期', w: 12, src: '设备台账' },
      ],
      impact: { text: '研发中心 3–5F 送风区域，约 160 人', people: 160, devices: 42, area: ['B2'] },
      risk: { level: '中', score: 61 },
      suggestions: ['安排暖通运维人员核查进风过滤器', '结合送风区域使用情况确认检修时间', '同型号机组 AHU-1/2 加入重点监测'],
      evidence: [{ k: '正常', v: '4%' }, { k: '进风过滤器堵塞', v: '93%' }, { k: '风机运行异常', v: '2%' }, { k: '传感器异常', v: '1%' }],
      models: ['TCN-GRU 故障诊断', '园区大模型'],
      assignee: 'u2', assigneeWhy: '暖通运维 · 当前位于研发中心 3F',
    },
    linkage: [
      { key: 'order', label: '关联预测性维护工单', sys: '设备运维', result: '已关联工单 WO-1214-118' },
      { key: 'ac', label: '登记 AHU-3 检修时间', sys: '楼宇自控 BA', result: '已登记检修时间，待暖通运维确认' },
    ],
    handleResult: '已更换进风过滤器，风机电流和送风量恢复正常。',
    review: 'TCN-GRU 复诊：“正常”概率 98%，过滤器压差恢复正常。',
    knowledge: '下次巡检复查风机电流和进风过滤器压差。',
    effect: { minutes: 35, savedKwh: 96 },
  },
}

SCENARIO_EVENTS.fence = {
  id: 'EV-1214-034', title: '周界攀爬翻越', cat: '安防', level: '紧急', place: '北侧周界 03 · 围栏',
  loc: { b: 'PR', f: 0, dev: 'CAM-PR-03', zoneTag: 'B2', cam: 'CAM-PR-03' },
  source: { model: 'DAST-Mamba 安防事件识别', mode: 'AI视觉主动发现（低照度增强）', conf: 0.95 },
  metric: { label: '行为', value: '攀爬翻越', thr: '周界禁区' },
  analysis: {
    summary: '北侧周界 03 存在攀爬风险，需安保人员现场核实。逆光可能影响判断，请结合周界告警记录复查。',
    causes: [{ text: '四路融合特征：时序行为“攀爬”得分 0.95', w: 64, src: 'DAST-Mamba' }, { text: '周界振动光纤同步报警', w: 24, src: '周界防范' }, { text: '通行授权待核查', w: 12, src: '门禁/访客' }],
    impact: { text: '北侧周界邻近研发中心，最近重要区域为数据机房（120m）', people: 0, devices: 3, area: ['B2'] },
    risk: { level: '高', score: 88 },
    suggestions: ['核查声光报警状态', '查看点位录像', '通知就近安保人员到场核查', '核对研发中心北门通行记录'],
    evidence: [{ k: '置信度', v: '0.95' }, { k: '振动光纤', v: '报警' }, { k: '授权', v: '待核查' }],
    models: ['DAST-Mamba', '退化感知增强', '园区大模型'], assignee: 'u3', assigneeWhy: '安保巡逻 · 距离 90m',
  },
  linkage: [
    { key: 'video', label: '查看北侧周界录像', sys: '视频监控', result: '已打开 CAM-PR-03 录像' },
    { key: 'alarm', label: '核查声光报警状态', sys: '周界防范', result: '已登记现场核查任务' },
    { key: 'door', label: '核查研发中心北门状态', sys: '门禁系统', result: '已登记北门核查任务' },
  ],
  handleResult: '安保到场时人员已离开，围栏无破损，已调取轨迹录像报备。',
  review: '视频复核：周界 10 分钟内无人员活动，解除警戒。',
  knowledge: '加强北侧周界 03 夜间巡逻。',
  effect: { minutes: 11 },
}

// 今日已归档（用于统计、追溯与 AI 助手查询）
const archivedFeedback = {
  '001': '安保巡查北侧周界，复查巡查区域后结束值守任务。',
  '004': '暖通运维人员检查舱内温控系统，清理回风口并恢复正常送风。',
  '007': '入口值守人员核对访客登记，完成通行核验。',
  '009': '值班人员确认乘客安全后，联系电梯维保人员检查门锁和停层记录。',
  '011': '门岗疏导进出车辆，恢复单向通行。',
  '013': '后厨人员按规定补齐防护用品，班组复查。',
  '015': '电气运维人员复测电池内阻，更换异常电池并检查连接端子。',
  '016': '楼层值班人员关闭空闲区域照明并核对控制时段。',
  '018': '楼道临时堆放物已清理，复查通道通行条件。',
  '020': '经现场劝导，电动车已移至楼外停车区。',
  '022': '运维人员完成组串巡检，复核发电功率。',
  '023': '班组核实交接班记录，确认岗位值守安排。'
}
const DONE = [
  ['EV-1214-001', '周界区域夜间人员徘徊', '安防', '重要', '02:13:40', '北侧周界 03', 'DAST-Mamba 安防事件识别', 16],
  ['EV-1214-004', '储能舱温度偏高', '设备', '一般', '05:48:02', '储能站', '设备在线监测', 22],
  ['EV-1214-007', '访客尾随进入', '通行', '重要', '08:41:15', '主入口人行闸机', 'DAST-Mamba 安防事件识别', 9],
  ['EV-1214-009', '电梯困人预警', '设备', '紧急', '09:05:33', '综合办公楼 2# 电梯', '设备在线监测', 11],
  ['EV-1214-011', '车辆逆行', '通行', '一般', '09:22:48', '车辆出入口', 'DAST-Mamba 安防事件识别', 6],
  ['EV-1214-013', '后厨人员未戴口罩帽', '安防', '一般', '10:16:20', '职工食堂后厨', 'DAST-Mamba 安防事件识别', 8],
  ['EV-1214-015', '数据机房 UPS 电池内阻偏高', '设备', '重要', '10:47:09', '综合办公楼 B1 机房', '设备在线监测', 47],
  ['EV-1214-016', '闲置区域照明未关闭', '能源', '一般', '11:30:51', '研发中心 6F', '能耗异常识别', 14],
  ['EV-1214-018', '楼道物品堆放', '消防', '一般', '11:58:27', '实验楼 2F 走廊', 'DAST-Mamba 安防事件识别', 29],
  ['EV-1214-020', '电动车违规上楼', '消防', '重要', '12:34:16', '研发中心 1# 电梯', 'DAST-Mamba 安防事件识别', 7],
  ['EV-1214-022', '光伏组串发电效率偏低', '能源', '一般', '13:05:44', '实验楼屋顶光伏', '分钟级能耗模型', 38],
  ['EV-1214-023', '人员离岗超时', '安防', '一般', '13:20:02', '1号配电房', 'DAST-Mamba 安防事件识别', 5],
].map(([id, title, cat, level, time, place, model, minutes]) => ({
  id, title, cat, level, time, place, handleResult: archivedFeedback[id.slice(-3)], loc: {}, closedAt: addMin(time, minutes), source: { model, mode: model === '设备在线监测' ? '设备上报' : 'AI主动发现' },
  step: 6, archived: true, minutes, assignee: { 安防: 'u3', 通行: 'u4', 设备: minutes % 2 ? 'u1' : 'u2', 能源: 'u6', 消防: 'u5' }[cat],
  timeline: [{ step: 0, time, actor: '平台', text: model + '记录异常' }, { step: 6, time: addMin(time, minutes), actor: '系统', text: `闭环归档，用时 ${minutes} 分钟` }],
}))

function addMin(t, m) {
  const [h, mi, s] = t.split(':').map(Number)
  const tot = h * 60 + mi + m
  return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const STAFF_NAMES = { u1: '张伟', u2: '李强', u3: '王磊', u4: '刘洋', u5: '陈刚', u6: '赵敏' }
function init(e, step, extra = {}) {
  const initial = e.id === 'EV-1214-027' ? '东门终端心跳中断' : e.id === 'EV-1214-029' ? '东侧通道占用超过 5 分钟' : e.metric.label + ' ' + e.metric.value
  const tl = [{ step: 0, time: e.time, actor: e.source.mode === '心跳检测' ? '设备监测' : 'AI', text: initial }]
  if (step >= 1) tl.push({ step: 1, time: addSec(e.time, 8), actor: 'AI', text: `完成多源研判，风险等级：${e.analysis.risk.level}` })
  const lv = e.level === '紧急' ? '一级' : e.level === '重要' ? '二级' : '三级'
  if (step >= 2) tl.push({ step: 2, time: addSec(e.time, 52), actor: '融合通信', text: `${lv}预警：已登记预警对象和通知渠道` })
  let more = {}
  if (step >= 3) {
    const u = STAFF_NAMES[e.analysis.assignee]
    tl.push({ step: 3, time: addSec(e.time, 140), actor: '值班调度', text: `派单至 ${u}，要求 30 分钟内到场` })
    tl.push({ step: 4, time: addSec(e.time, 260), actor: u, text: '已接单，正在前往', sub: true })
    if (extra.mobile === 'arrived') tl.push({ step: 4, time: addSec(e.time, 900), actor: u, text: '已到达现场，开始处置', sub: true })
    more = { assignee: e.analysis.assignee, mobile: 'accepted' }
  }
  return { ...e, step, timeline: tl, linkDone: {}, assignee: null, mobile: null, ...more, ...extra }
}
function addSec(t, s) {
  const [h, m, x] = t.split(':').map(Number)
  const tot = h * 3600 + m * 60 + x + s
  return [Math.floor(tot / 3600), Math.floor(tot / 60) % 60, tot % 60].map(v => String(v).padStart(2, '0')).join(':')
}

export function seedEvents() {
  return [init(A, 1), init(B, 1), init(C, 2), init(D, 3), init(E, 3, { mobile: 'arrived' }), ...DONE]
}
export function makeScenarioEvent(key, time) {
  const e = { ...SCENARIO_EVENTS[key], time }
  return init(e, 0)
}
export { addSec, addMin }
