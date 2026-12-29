-- M02 空间与台账。草案见 docs/02 第 2.5 节。

CREATE TABLE buildings (                   -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(16) NOT NULL, name varchar(60) NOT NULL, floor_count int NOT NULL,
  area_m2 numeric(10,2), usage_type varchar(30), map_x numeric(6,3), map_y numeric(6,3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX uk_buildings_code ON buildings (code) WHERE deleted_at IS NULL;

CREATE TABLE floors (                      -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  building_id bigint NOT NULL, floor_no int NOT NULL, name varchar(20) NOT NULL, plan_file_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_floors_building_id FOREIGN KEY (building_id) REFERENCES buildings (id)
);

CREATE UNIQUE INDEX uk_floors ON floors (building_id, floor_no) WHERE deleted_at IS NULL;

CREATE TABLE rooms (                       -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  floor_id bigint NOT NULL, code varchar(30) NOT NULL, name varchar(60) NOT NULL,
  usage_type varchar(30), polygon jsonb,    -- 在楼层图上的轮廓
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_rooms_floor_id FOREIGN KEY (floor_id) REFERENCES floors (id)
);

CREATE UNIQUE INDEX uk_rooms ON rooms (floor_id, code) WHERE deleted_at IS NULL;

CREATE TABLE subsystems (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(20) NOT NULL UNIQUE, name varchar(40) NOT NULL,
  vendor varchar(80), protocol varchar(40), enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE devices (                     -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  asset_no varchar(40) NOT NULL, point_code varchar(40), name varchar(80) NOT NULL,
  category varchar(30) NOT NULL, model varchar(80), manufacturer varchar(80), serial_no varchar(80),
  subsystem_id bigint NOT NULL, building_id bigint, floor_id bigint, room_id bigint,
  is_key boolean NOT NULL DEFAULT false, controllable boolean NOT NULL DEFAULT false,
  commissioned_on date, rated_params jsonb,             -- 铭牌参数，如 {"capacityKva":1250}
  health_score numeric(4,1), health_scored_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_devices_subsystem_id FOREIGN KEY (subsystem_id) REFERENCES subsystems (id),
  CONSTRAINT fk_devices_building_id FOREIGN KEY (building_id) REFERENCES buildings (id),
  CONSTRAINT fk_devices_floor_id FOREIGN KEY (floor_id) REFERENCES floors (id),
  CONSTRAINT fk_devices_room_id FOREIGN KEY (room_id) REFERENCES rooms (id)
);

CREATE UNIQUE INDEX uk_devices_asset_no ON devices (asset_no) WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX uk_devices_point_code ON devices (point_code) WHERE deleted_at IS NULL AND point_code IS NOT NULL;

CREATE TABLE device_locations (            -- 设备搬过哪些地方
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id bigint NOT NULL, building_id bigint, floor_id bigint, room_id bigint,
  valid_from timestamptz NOT NULL, valid_to timestamptz, moved_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_device_locations_device_id FOREIGN KEY (device_id) REFERENCES devices (id),
  CONSTRAINT fk_device_locations_building_id FOREIGN KEY (building_id) REFERENCES buildings (id),
  CONSTRAINT fk_device_locations_floor_id FOREIGN KEY (floor_id) REFERENCES floors (id),
  CONSTRAINT fk_device_locations_room_id FOREIGN KEY (room_id) REFERENCES rooms (id)
);

CREATE UNIQUE INDEX uk_device_locations_now ON device_locations (device_id) WHERE valid_to IS NULL;

CREATE TABLE device_points (               -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id bigint NOT NULL, code varchar(40) NOT NULL, name varchar(40) NOT NULL,
  unit varchar(16), source_address varchar(200),        -- 对方系统里的地址
  scale numeric(12,6) NOT NULL DEFAULT 1, sample_seconds int NOT NULL DEFAULT 60,
  normal_min numeric(14,4), normal_max numeric(14,4),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_device_points_device_id FOREIGN KEY (device_id) REFERENCES devices (id)
);

CREATE UNIQUE INDEX uk_device_points ON device_points (device_id, code) WHERE deleted_at IS NULL;

CREATE INDEX ix_floors_plan_file_id ON floors (plan_file_id);
CREATE INDEX ix_devices_subsystem_id ON devices (subsystem_id);
CREATE INDEX ix_devices_building_id ON devices (building_id);
CREATE INDEX ix_devices_floor_id ON devices (floor_id);
CREATE INDEX ix_devices_room_id ON devices (room_id);
CREATE INDEX ix_device_locations_building_id ON device_locations (building_id);
CREATE INDEX ix_device_locations_floor_id ON device_locations (floor_id);
CREATE INDEX ix_device_locations_room_id ON device_locations (room_id);
