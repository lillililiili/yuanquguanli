-- 开发和测试用的接线图，照旧原型画的。真的接线图等园区给（docs/01 的 Q01），变压器容量留空。储能最大功率 500 kW 是开发用的假数。
-- 每次启动都执行一遍（${flyway:timestamp}），设备或测点后来才有的也能连上。
INSERT INTO power_nodes (code, name, type, device_id, voltage_level, pos_x, pos_y)
SELECT v.code, v.name, v.type, d.id, v.level, v.x, v.y FROM (VALUES
  ('L1','10kV 进线 Ⅰ','LINE',NULL,'10kV',300,24),
  ('AH1','进线柜 AH1','BREAKER','P1-HV1','10kV',300,70),
  ('M1','关口计量 Ⅰ','METER','P1-HV2','10kV',300,114),
  ('TR1','1#变压器','TRANSFORMER','P1-TR1','10kV',300,172),
  ('1AA1','低压总柜 1AA1','BREAKER','P1-CAB1','0.4kV',300,240),
  ('BUS1','0.4kV Ⅰ 段母线','BUS',NULL,'0.4kV',300,300),
  ('L2','10kV 进线 Ⅱ','LINE',NULL,'10kV',790,24),
  ('AH2','进线柜 AH2','BREAKER','P1-HV3','10kV',790,70),
  ('M2','关口计量 Ⅱ','METER','P1-HV4','10kV',790,114),
  ('TR2','2#变压器','TRANSFORMER','P1-TR2','10kV',790,172),
  ('2AA1','低压总柜 2AA1','BREAKER','P1-CAB2','0.4kV',790,240),
  ('BUS2','0.4kV Ⅱ 段母线','BUS',NULL,'0.4kV',790,300),
  ('TIE','母联','BREAKER','P1-CAB3','0.4kV',610,300),
  ('Q1','综合办公楼 1–3F、7–12F 开关','BREAKER','P1-FD1','0.4kV',50,346),
  ('Q2','培训中心开关','BREAKER','P1-FD2','0.4kV',135,346),
  ('Q3','职工食堂开关','BREAKER','P1-FD3','0.4kV',220,346),
  ('Q4','配电房和储能站开关','BREAKER','P1-FD4','0.4kV',305,346),
  ('Q5','研发中心开关','BREAKER','P1-FD5','0.4kV',670,346),
  ('Q6','实验楼开关','BREAKER','P1-FD6','0.4kV',790,346),
  ('Q7','综合办公楼 4–6F 开关','BREAKER','P1-FD7','0.4kV',910,346),
  ('F1','综合办公楼|1–3F、7–12F','LOAD','P1-FD1','0.4kV',50,400),
  ('F2','培训中心','LOAD','P1-FD2','0.4kV',135,400),
  ('F3','职工食堂','LOAD','P1-FD3','0.4kV',220,400),
  ('F4','配电房|储能站','LOAD','P1-FD4','0.4kV',305,400),
  ('PV1','光伏 1','PV','PV-01','0.4kV',390,400),
  ('PV2','光伏 2','PV','PV-02','0.4kV',465,400),
  ('ES1','储能','STORAGE','E1-PCS','0.4kV',545,400),
  ('F5','研发中心','LOAD','P1-FD5','0.4kV',670,400),
  ('F6','实验楼','LOAD','P1-FD6','0.4kV',790,400),
  ('F7','综合办公楼|4–6F','LOAD','P1-FD7','0.4kV',910,400)
) v(code, name, type, device, level, x, y)
LEFT JOIN devices d ON d.point_code = v.device AND d.deleted_at IS NULL
ON CONFLICT DO NOTHING;

UPDATE power_nodes n SET device_id = d.id FROM devices d
WHERE n.device_id IS NULL AND n.deleted_at IS NULL AND d.deleted_at IS NULL AND d.point_code = CASE n.code
  WHEN 'AH2' THEN 'P1-HV3' WHEN 'M2' THEN 'P1-HV4'
  ELSE regexp_replace(n.code, '^[QF]([1-7])$', 'P1-FD\1') END;

UPDATE power_nodes SET rated_capacity_kva = 500 WHERE code = 'ES1' AND rated_capacity_kva IS NULL AND deleted_at IS NULL;

INSERT INTO power_links (from_node_id, to_node_id)
SELECT a.id, b.id FROM (VALUES
  ('L1','AH1'),('AH1','M1'),('M1','TR1'),('TR1','1AA1'),('1AA1','BUS1'),
  ('L2','AH2'),('AH2','M2'),('M2','TR2'),('TR2','2AA1'),('2AA1','BUS2'),
  ('BUS1','TIE'),('TIE','BUS2'),
  ('BUS1','Q1'),('Q1','F1'),('BUS1','Q2'),('Q2','F2'),('BUS1','Q3'),('Q3','F3'),('BUS1','Q4'),('Q4','F4'),
  ('PV1','BUS1'),('PV2','BUS1'),('ES1','BUS1'),
  ('BUS2','Q5'),('Q5','F5'),('BUS2','Q6'),('Q6','F6'),('BUS2','Q7'),('Q7','F7')
) v(f, t)
JOIN power_nodes a ON a.code = v.f AND a.deleted_at IS NULL
JOIN power_nodes b ON b.code = v.t AND b.deleted_at IS NULL
ON CONFLICT DO NOTHING;

-- 元件的哪个量取哪个测点。进线的电压电流取进线柜，储能电量取 BMS，其余取元件自己的设备
INSERT INTO power_point_maps (node_id, metric, point_id)
SELECT n.id, m.metric, p.id FROM power_nodes n
JOIN (VALUES
  ('BREAKER','SWITCH','switch'),('BREAKER','CURRENT_A','current_a'),
  ('LINE','VOLTAGE_KV','voltage_kv'),('LINE','CURRENT_A','current_a'),
  ('METER','POWER_KW','power_kw'),('METER','VOLTAGE_KV','voltage_kv'),('METER','POWER_FACTOR','power_factor'),
  ('METER','FREQUENCY_HZ','frequency_hz'),('METER','THDU_PCT','thdu_pct'),('METER','UNBALANCE_PCT','unbalance_pct'),
  ('TRANSFORMER','APPARENT_KVA','apparent_kva'),('TRANSFORMER','OIL_TEMP_C','oil_temp_c'),
  ('LOAD','POWER_KW','power_kw'),('PV','POWER_KW','power_kw'),('PV','TODAY_KWH','today_kwh'),
  ('STORAGE','POWER_KW','power_kw'),('STORAGE','SOC_PCT','soc_pct'),('STORAGE','AVAILABLE_KWH','available_kwh')
) m(type, metric, code) ON m.type = n.type
JOIN devices d ON d.deleted_at IS NULL AND CASE
  WHEN n.code = 'L1' THEN d.point_code = 'P1-HV1'
  WHEN n.code = 'L2' THEN d.point_code = 'P1-HV3'
  WHEN m.metric IN ('SOC_PCT','AVAILABLE_KWH') THEN d.point_code = 'E1-BMS'
  ELSE d.id = n.device_id END
JOIN device_points p ON p.device_id = d.id AND p.code = m.code AND p.deleted_at IS NULL
WHERE n.deleted_at IS NULL
ON CONFLICT DO NOTHING;
