-- 开发和测试用的识别算法、摄像机分配、周界防区。真实的算法和防区清单等对方给（docs/01 的 Q06、Q07）。
-- 摄像机不用写在这里：台账里类别是摄像机的设备会自动登记，见 CameraRegistry。
-- 改了这个文件，下次启动会重新执行，所以每条都要能重复执行。
INSERT INTO ai_algorithms (code, name, threshold, enabled) VALUES
  ('ABNORMAL','异常事件识别',0.80,true),
  ('PERIMETER','周界入侵、攀爬',0.85,true),
  ('FIRE_LANE','消防通道占用',0.85,true),
  ('SMOKE_FIRE','烟火识别',0.80,true),
  ('ON_DUTY','人员离岗、睡岗',0.85,true),
  ('CROWD','人员聚集、尾随',0.85,true),
  ('PROTECTION','未戴安全帽、口罩',0.85,true),
  ('EBIKE','电动车进电梯',0.85,true)
ON CONFLICT DO NOTHING;

INSERT INTO cameras (device_id, channel_no)
SELECT device_id, coalesce(point_code, asset_no) FROM v_device_state WHERE category = 'CAMERA'
ON CONFLICT DO NOTHING;

INSERT INTO camera_algorithms (camera_id, algorithm_id)
SELECT c.id, a.id FROM cameras c JOIN v_device_state d ON d.device_id = c.device_id CROSS JOIN ai_algorithms a
WHERE c.deleted_at IS NULL AND (a.code IN ('ABNORMAL','SMOKE_FIRE')
  OR (a.code IN ('PERIMETER','FIRE_LANE','CROWD') AND d.floor_name = '1F')
  OR (a.code = 'ON_DUTY' AND d.building_name LIKE '%配电%'))
ON CONFLICT DO NOTHING;

INSERT INTO perimeter_zones (code, name)
SELECT 'Z' || lpad(i::text, 2, '0'), (ARRAY['北侧','东侧','南侧','西侧'])[1 + (i - 1) / 6] || '周界 ' || lpad((1 + (i - 1) % 6)::text, 2, '0')
FROM generate_series(1, 24) i
ON CONFLICT DO NOTHING;

-- 台账里的 24 个周界探测器，PERI-01 对 Z01，依次类推
UPDATE perimeter_zones z SET device_id = d.device_id FROM v_device_state d
WHERE d.point_code = 'PERI-' || substr(z.code, 2) AND z.code ~ '^Z[0-9]{2}$' AND z.device_id IS DISTINCT FROM d.device_id;
