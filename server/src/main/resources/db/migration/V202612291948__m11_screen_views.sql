-- 园区大屏用的只读视图
CREATE VIEW v_floor AS
  SELECT f.id AS floor_id, f.floor_no, f.name AS floor_name, b.id AS building_id
  FROM floors f JOIN buildings b ON b.id = f.building_id WHERE f.deleted_at IS NULL AND b.deleted_at IS NULL;

-- 每个停车分区的车位总数和空位
CREATE VIEW v_parking_zone AS
  SELECT zone, count(*)::int AS total, (count(*) FILTER (WHERE status = 'FREE'))::int AS free
  FROM parking_spaces WHERE deleted_at IS NULL GROUP BY zone;
