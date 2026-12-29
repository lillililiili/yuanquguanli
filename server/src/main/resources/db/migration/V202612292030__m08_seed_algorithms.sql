-- M08 识别种类是定死的 8 种，装好就有，默认停用。在“智慧安防”页启用
INSERT INTO ai_algorithms (code, name, threshold, enabled) VALUES
  ('ABNORMAL','异常事件识别',0.80,false),
  ('PERIMETER','周界入侵、攀爬',0.85,false),
  ('FIRE_LANE','消防通道占用',0.85,false),
  ('SMOKE_FIRE','烟火识别',0.80,false),
  ('ON_DUTY','人员离岗、睡岗',0.85,false),
  ('CROWD','人员聚集、尾随',0.85,false),
  ('PROTECTION','未戴安全帽、口罩',0.85,false),
  ('EBIKE','电动车进电梯',0.85,false)
ON CONFLICT (code) DO NOTHING;
