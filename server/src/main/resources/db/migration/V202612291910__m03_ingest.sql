-- 设备接入要用的列、视图和函数。

-- M02：测点地址归哪个网关。不同网关里的地址可以一样。
ALTER TABLE device_points ADD COLUMN gateway_id bigint;
CREATE UNIQUE INDEX uk_device_points_address ON device_points (gateway_id, source_address)
  WHERE deleted_at IS NULL AND gateway_id IS NOT NULL AND source_address IS NOT NULL;

-- 没删的测点，各模块查询都用它
CREATE VIEW v_device_point AS
  SELECT p.id AS point_id, p.device_id, p.gateway_id, p.code, p.name, p.unit, p.source_address, p.scale, p.sample_seconds,
    p.normal_min, p.normal_max, d.name AS device_name, d.asset_no, d.building_id, d.floor_id
  FROM device_points p JOIN devices d ON d.id = p.device_id WHERE p.deleted_at IS NULL AND d.deleted_at IS NULL;

-- M03
ALTER TABLE gateways ADD COLUMN online_since timestamptz;
ALTER TABLE device_commands ADD COLUMN gateway_id bigint;
CREATE INDEX ix_device_commands_gateway_id ON device_commands (gateway_id);
CREATE INDEX ix_device_commands_open ON device_commands (created_at) WHERE status IN ('PENDING','SENT');
CREATE SEQUENCE device_command_no_seq;

-- 哪些测点的哪个小时要重算
CREATE TABLE point_hours_dirty (
  point_id bigint NOT NULL, hour_start timestamptz NOT NULL,
  PRIMARY KEY (point_id, hour_start)
);

-- 同时符合几种情况时只显示一个：维修中、告警、离线、未知、在线
CREATE FUNCTION device_display_status(conn varchar, alarms int, repairs int) RETURNS varchar
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN repairs > 0 THEN 'REPAIRING' WHEN alarms > 0 THEN 'ALARM' ELSE conn END
$$;

-- 读数表按北京时间一天一个分区，要写哪天就建哪天
CREATE FUNCTION ensure_point_partition(d date) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE t text := 'point_readings_' || to_char(d, 'YYYYMMDD');
BEGIN
  IF to_regclass(t) IS NOT NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(202612291910);
  IF to_regclass(t) IS NOT NULL THEN RETURN false; END IF; -- 等锁的时候别人建好了
  EXECUTE format('CREATE TABLE %I PARTITION OF point_readings FOR VALUES FROM (%L) TO (%L)', t,
    d::timestamp AT TIME ZONE 'Asia/Shanghai', (d + 1)::timestamp AT TIME ZONE 'Asia/Shanghai');
  RETURN true;
END $$;
