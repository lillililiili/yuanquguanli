-- 开发和测试用的电表：园区总表、31 个楼层表，每层再分空调、照明、动力、其他。真的电表清单等园区给（docs/01 的 Q02）。
-- 每次启动都执行一遍（${flyway:timestamp}），测点后来才有的也能连上。
INSERT INTO energy_meters (meter_no, name, device_id, scope, category, building_id, floor_id)
SELECT d.point_code || COALESCE('-' || c.category, ''),
  CASE WHEN d.point_code = 'P1-MTR' THEN '园区总表' ELSE b.name || ' ' || f.name || COALESCE(' ' || c.name, '') END,
  d.id, CASE WHEN d.point_code = 'P1-MTR' THEN 'PARK' WHEN c.category IS NULL THEN 'FLOOR' ELSE 'CATEGORY' END,
  c.category, CASE WHEN d.point_code <> 'P1-MTR' THEN d.building_id END, CASE WHEN d.point_code <> 'P1-MTR' THEN d.floor_id END
FROM devices d JOIN buildings b ON b.id = d.building_id JOIN floors f ON f.id = d.floor_id
JOIN (VALUES (NULL, NULL), ('HVAC', '空调'), ('LIGHTING', '照明'), ('POWER', '动力'), ('OTHER', '其他')) c(category, name)
  ON d.point_code <> 'P1-MTR' OR c.category IS NULL
WHERE d.point_code ~ '^(P1-MTR|B[1-5]-F\d+-MTR)$' AND d.deleted_at IS NULL
ON CONFLICT DO NOTHING;

UPDATE energy_meters m SET parent_meter_id = p.id FROM energy_meters p
WHERE m.parent_meter_id IS NULL AND m.deleted_at IS NULL AND p.deleted_at IS NULL
  AND p.meter_no = CASE m.scope WHEN 'FLOOR' THEN 'P1-MTR' WHEN 'CATEGORY' THEN regexp_replace(m.meter_no, '-(HVAC|LIGHTING|POWER|OTHER)$', '') END;

UPDATE energy_meters m SET point_id = p.id FROM device_points p
WHERE m.point_id IS NULL AND m.deleted_at IS NULL AND p.deleted_at IS NULL AND p.device_id = m.device_id
  AND p.code = 'energy_' || COALESCE(lower(m.category) || '_', '') || 'kwh';
