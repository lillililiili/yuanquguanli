-- 测点当前值超出正常范围的。只看在线设备，断线的旧值不算；范围没填的一边不比
CREATE VIEW v_point_abnormal AS
  SELECT p.point_id, p.device_id, p.name, p.unit, l.value_num, l.collected_at, p.normal_min, p.normal_max
  FROM v_device_point p JOIN point_latest l ON l.point_id = p.point_id JOIN device_states s ON s.device_id = p.device_id
  WHERE s.connection = 'ONLINE' AND l.quality <> 'MISSING' AND (l.value_num < p.normal_min OR l.value_num > p.normal_max);
