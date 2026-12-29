-- 开发用的告警规则，配合设备模拟器看事件怎么生成。真的阈值由园区定，在“系统管理 → 告警规则”里填。
INSERT INTO event_rules (name, category, level, condition, duration_seconds, enabled)
SELECT v.name, v.category, v.level, v.condition::jsonb, v.seconds, true FROM (VALUES
  ('环境温度过高','ENVIRONMENT','IMPORTANT','{"pointCode":"temp_c","operator":"GT","threshold":35,"unit":"℃","deviceCategory":"ENV"}',120),
  ('烟温探测器温度过高','FIRE','URGENT','{"pointCode":"temp_c","operator":"GE","threshold":54,"unit":"℃","deviceCategory":"SMOKE"}',0),
  ('变压器温度过高','ENERGY','URGENT','{"pointCode":"oil_temp_c","operator":"GT","threshold":90,"unit":"℃","deviceCategory":"TRANSFORMER"}',60),
  ('电池温度过高','ENERGY','URGENT','{"pointCode":"max_temp_c","operator":"GT","threshold":45,"unit":"℃","deviceCategory":"BMS"}',60)
) v(name, category, level, condition, seconds)
ON CONFLICT DO NOTHING;
