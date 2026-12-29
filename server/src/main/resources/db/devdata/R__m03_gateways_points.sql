-- 开发用的网关和测点。依赖 R__m02_assets.sql 里的设备，文件名排在它后面。每条都能重复执行。
-- 网关密钥都是 Park-dev-gateway。真的网关和测点表等 docs/01 的 Q02、Q03。
INSERT INTO gateways (code, name, subsystem_id, secret_hash)
SELECT 'GW-' || s.code, s.name || '网关', s.id, encode(sha256('Park-dev-gateway'), 'hex')
FROM subsystems s
ON CONFLICT DO NOTHING;
-- 算法服务也按网关接入，下面不挂设备
INSERT INTO gateways (code, name, subsystem_id, secret_hash)
SELECT 'GW-MODEL', '算法服务', id, encode(sha256('Park-dev-gateway'), 'hex') FROM subsystems WHERE code = 'ENERGY'
ON CONFLICT DO NOTHING;

-- 接线图是按旧原型画的，真的接线图等 docs/01 的 Q01。
INSERT INTO devices (asset_no, point_code, name, category, subsystem_id, building_id, floor_id, room_id, is_key, controllable)
SELECT v.asset_no, v.point_code, v.name, 'CABINET', s.id, b.id, f.id, r.id, false, false FROM (VALUES
  ('P1-CABINET-006','P1-HV3','10kV 进线柜 AH2','HV'),
  ('P1-CABINET-007','P1-HV4','10kV 计量柜 2','HV'),
  ('P1-CABINET-008','P1-FD1','出线柜 综合办公楼 1–3F、7–12F','LV'),
  ('P1-CABINET-009','P1-FD2','出线柜 培训中心','LV'),
  ('P1-CABINET-010','P1-FD3','出线柜 职工食堂','LV'),
  ('P1-CABINET-011','P1-FD4','出线柜 配电房和储能站','LV'),
  ('P1-CABINET-012','P1-FD5','出线柜 研发中心','LV'),
  ('P1-CABINET-013','P1-FD6','出线柜 实验楼','LV'),
  ('P1-CABINET-014','P1-FD7','出线柜 综合办公楼 4–6F','LV')
) v(asset_no, point_code, name, room)
JOIN subsystems s ON s.code = 'POWER' JOIN buildings b ON b.code = 'P1' AND b.deleted_at IS NULL
JOIN floors f ON f.building_id = b.id AND f.deleted_at IS NULL
JOIN rooms r ON r.floor_id = f.id AND r.code = v.room AND r.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- 24 个周界探测器在室外，不属于哪栋楼。PERI-01～06 北侧，07～12 东侧，13～18 南侧，19～24 西侧
INSERT INTO devices (asset_no, point_code, name, category, subsystem_id, is_key, controllable)
SELECT 'OUT-PERIMETER-' || lpad(i::text, 3, '0'), 'PERI-' || lpad(i::text, 2, '0'),
  (ARRAY['北侧','东侧','南侧','西侧'])[1 + (i - 1) / 6] || '周界探测器 ' || lpad((1 + (i - 1) % 6)::text, 2, '0'), 'PERIMETER', s.id, false, false
FROM generate_series(1, 24) i JOIN subsystems s ON s.code = 'SECURITY'
ON CONFLICT DO NOTHING;

-- 储能要能收充放电计划
UPDATE devices SET controllable = true WHERE point_code = 'E1-PCS' AND NOT controllable;

INSERT INTO device_points (device_id, code, name, unit, sample_seconds)
SELECT d.id, p.code, p.name, p.unit, 60 FROM (VALUES
  -- 开关位置：值 1 合闸、0 分闸
  ('^P1-(HV1|HV3|CAB[123]|FD[1-7])$','switch','开关位置',NULL),
  ('^P1-(HV1|HV3)$','voltage_kv','电压','kV'),
  ('^P1-(HV1|HV3|CAB[12]|FD[1-7])$','current_a','电流','A'),
  ('^P1-(HV2|HV4|FD[1-7])$','power_kw','有功功率','kW'),
  ('^P1-(HV2|HV4)$','voltage_kv','电压','kV'),
  ('^P1-(HV2|HV4)$','power_factor','功率因数',NULL),
  ('^P1-(HV2|HV4)$','frequency_hz','频率','Hz'),
  ('^P1-(HV2|HV4)$','thdu_pct','电压总谐波畸变率','%'),
  ('^P1-(HV2|HV4)$','unbalance_pct','三相不平衡度','%'),
  ('^P1-TR[12]$','apparent_kva','视在功率','kVA'),
  ('^P1-TR[12]$','oil_temp_c','温度','℃'),
  ('^PV-0[12]$','power_kw','发电功率','kW'),
  ('^PV-0[12]$','today_kwh','今日发电','kWh'),
  ('^PV-0[12]$','inner_temp_c','机内温度','℃'),
  -- 储能功率：正数放电，负数充电
  ('^E1-PCS$','power_kw','充放电功率','kW'),
  ('^E1-BMS$','soc_pct','储能电量','%'),
  ('^E1-BMS$','available_kwh','可放电量','kWh'),
  ('^E1-BMS$','max_temp_c','最高电池温度','℃'),
  ('^E1-PCS$','module_temp_c','模块温度','℃'),
  -- 电表都是累计值，只增不减
  ('^(P1-MTR|B[1-5]-F\d+-MTR)$','energy_kwh','累计电量','kWh'),
  ('^B[1-5]-F\d+-MTR$','energy_hvac_kwh','空调累计电量','kWh'),
  ('^B[1-5]-F\d+-MTR$','energy_lighting_kwh','照明累计电量','kWh'),
  ('^B[1-5]-F\d+-MTR$','energy_power_kwh','动力累计电量','kWh'),
  ('^B[1-5]-F\d+-MTR$','energy_other_kwh','其他累计电量','kWh'),
  ('^(P1-MTR|B[1-5]-F\d+-MTR)$','power_kw','有功功率','kW')
) p(pattern, code, name, unit)
JOIN devices d ON d.point_code ~ p.pattern AND d.deleted_at IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO device_points (device_id, code, name, unit, sample_seconds, normal_min, normal_max)
SELECT d.id, p.code, p.name, p.unit, 60, p.lo, p.hi FROM (VALUES
  ('AC','switch','开关状态',NULL,NULL,NULL),
  ('AC','room_temp_c','室内温度','℃',16,28),
  ('AC','set_temp_c','设定温度','℃',NULL,NULL),
  ('AC','mode','模式',NULL,NULL,NULL),
  ('AC','fan_speed','风速',NULL,NULL,NULL),
  ('AC','power_kw','功率','kW',NULL,NULL),
  ('LIGHT','switch','开关状态',NULL,NULL,NULL),
  ('LIGHT','brightness_pct','亮度','%',NULL,NULL),
  ('LIGHT','power_kw','功率','kW',NULL,NULL),
  ('SMOKE','smoke_dbm','烟雾浓度','dB/m',NULL,0.05),
  ('SMOKE','temp_c','温度','℃',NULL,54),
  ('SMOKE','co_ppm','一氧化碳','ppm',NULL,24),
  ('ENV','temp_c','温度','℃',10,35),
  ('ENV','humidity_pct','湿度','%RH',20,80),
  ('ENV','co2_ppm','二氧化碳','ppm',NULL,1000),
  ('ENV','pm25','PM2.5','μg/m³',NULL,75),
  ('DOOR','door_open','门状态',NULL,NULL,NULL),
  ('CAMERA','video_online','视频信号',NULL,1,NULL),
  ('PERIMETER','ALARM','报警状态',NULL,NULL,NULL),
  ('PERIMETER','ARMED','布防状态',NULL,NULL,NULL),
  ('FAN','switch','开关状态',NULL,NULL,NULL),
  ('FAN','current_a','电流','A',1,NULL),
  ('FAN','air_volume','风量','m³/h',1000,NULL),
  ('AHU','switch','开关状态',NULL,NULL,NULL),
  ('AHU','filter_pa','过滤器压差','Pa',NULL,150),
  ('AHU','current_a','风机电流','A',NULL,8.5),
  ('AHU','air_volume','送风量','m³/h',4200,NULL)
) p(category, code, name, unit, lo, hi)
JOIN devices d ON d.category = p.category AND d.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- 正常范围，超出就该看一眼。会不会生成事件由 M04 的规则定
UPDATE device_points p SET normal_max = v.hi FROM (VALUES
  ('TRANSFORMER','oil_temp_c',90),('PV_INVERTER','inner_temp_c',55),('BMS','max_temp_c',35),('PCS','module_temp_c',45)
) v(category, code, hi) JOIN devices d ON d.category = v.category
WHERE p.device_id = d.id AND p.code = v.code AND p.normal_max IS NULL;

-- 地址就用“点位编号.测点”，归本子系统的网关
UPDATE device_points p SET gateway_id = g.id, source_address = d.point_code || '.' || p.code
FROM devices d JOIN gateways g ON g.subsystem_id = d.subsystem_id AND g.deleted_at IS NULL AND g.code <> 'GW-MODEL'
WHERE p.device_id = d.id AND p.gateway_id IS NULL AND d.point_code IS NOT NULL;

-- 门禁能远程开门；已经建好的开发库也改过来
UPDATE devices SET controllable = true WHERE category = 'DOOR' AND NOT controllable;

INSERT INTO device_locations (device_id, building_id, floor_id, room_id, valid_from)
SELECT id, building_id, floor_id, room_id, created_at FROM devices
ON CONFLICT DO NOTHING;
