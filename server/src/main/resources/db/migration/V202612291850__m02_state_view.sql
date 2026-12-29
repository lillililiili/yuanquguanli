-- 没删的设备、所在位置和当前状态，各模块查询都用它。没上报过的设备是 UNKNOWN
CREATE VIEW v_device_state AS
  SELECT d.id AS device_id, d.asset_no, d.point_code, d.name, d.category, d.subsystem_id, sub.code AS subsystem_code,
    d.building_id, b.name AS building_name, d.floor_id, f.name AS floor_name, d.room_id, r.name AS room_name,
    d.is_key, d.controllable, coalesce(s.connection, 'UNKNOWN') AS connection,
    coalesce(s.display_status, 'UNKNOWN') AS display_status, s.last_collected_at
  FROM devices d JOIN subsystems sub ON sub.id = d.subsystem_id
    LEFT JOIN buildings b ON b.id = d.building_id LEFT JOIN floors f ON f.id = d.floor_id
    LEFT JOIN rooms r ON r.id = d.room_id LEFT JOIN device_states s ON s.device_id = d.id
  WHERE d.deleted_at IS NULL;
