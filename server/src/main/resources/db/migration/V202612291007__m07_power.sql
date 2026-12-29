-- M07 供配电。草案见 docs/02 第 2.5 节。

CREATE TABLE power_nodes (                 -- 软删除；主接线图上的元件
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(40) NOT NULL, name varchar(60) NOT NULL,
  type varchar(20) NOT NULL,               -- LINE / BREAKER / BUS / TRANSFORMER / PV / STORAGE / LOAD / METER
  device_id bigint, voltage_level varchar(10), rated_capacity_kva numeric(10,2),
  pos_x numeric(8,2) NOT NULL, pos_y numeric(8,2) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_power_nodes_type CHECK (type IN ('LINE','BREAKER','BUS','TRANSFORMER','PV','STORAGE','LOAD','METER'))
);

CREATE UNIQUE INDEX uk_power_nodes_code ON power_nodes (code) WHERE deleted_at IS NULL;

CREATE TABLE power_links (                 -- 软删除；元件之间的连线
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_node_id bigint NOT NULL, to_node_id bigint NOT NULL, CHECK (from_node_id <> to_node_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_power_links_from_node_id FOREIGN KEY (from_node_id) REFERENCES power_nodes (id),
  CONSTRAINT fk_power_links_to_node_id FOREIGN KEY (to_node_id) REFERENCES power_nodes (id)
);

CREATE UNIQUE INDEX uk_power_links ON power_links (from_node_id, to_node_id) WHERE deleted_at IS NULL;

CREATE TABLE power_point_maps (            -- 元件的哪个量取哪个测点
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  node_id bigint NOT NULL, metric varchar(24) NOT NULL, point_id bigint NOT NULL,
  UNIQUE (node_id, metric),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_power_point_maps_node_id FOREIGN KEY (node_id) REFERENCES power_nodes (id)
);

CREATE TABLE power_minutely (              -- 园区功率，每分钟一条
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  minute_at timestamptz NOT NULL UNIQUE, load_kw numeric(12,3), grid_kw numeric(12,3),
  pv_kw numeric(12,3), storage_kw numeric(12,3),        -- 正数放电，负数充电
  soc_pct numeric(5,2), quality varchar(16) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_power_minutely_quality CHECK (quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING'))
);

CREATE TABLE transformer_hourly (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  node_id bigint NOT NULL, hour_start timestamptz NOT NULL, avg_kva numeric(12,3), max_kva numeric(12,3),
  capacity_kva_snapshot numeric(10,2) NOT NULL, max_load_rate_pct numeric(6,2), max_oil_temp_c numeric(5,1),
  UNIQUE (node_id, hour_start),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_transformer_hourly_node_id FOREIGN KEY (node_id) REFERENCES power_nodes (id)
);

CREATE TABLE power_quality_records (       -- 每 10 分钟一条
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  node_id bigint NOT NULL, measured_at timestamptz NOT NULL, voltage_kv numeric(8,3), frequency_hz numeric(6,3),
  power_factor numeric(5,4), thdu_pct numeric(6,3), unbalance_pct numeric(6,3), quality varchar(16) NOT NULL,
  UNIQUE (node_id, measured_at),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_power_quality_records_quality CHECK (quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING')),
  CONSTRAINT fk_power_quality_records_node_id FOREIGN KEY (node_id) REFERENCES power_nodes (id)
);

CREATE TABLE storage_plans (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_no varchar(32) NOT NULL UNIQUE, node_id bigint NOT NULL,
  mode varchar(12) NOT NULL,               -- CHARGE / DISCHARGE
  power_kw numeric(12,3) NOT NULL CHECK (power_kw > 0), start_at timestamptz NOT NULL, end_at timestamptz NOT NULL,
  min_soc_pct numeric(5,2) NOT NULL, max_soc_pct numeric(5,2) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PENDING', created_by bigint NOT NULL, confirmed_by bigint,
  confirmed_at timestamptz, command_id bigint, actual_energy_kwh numeric(12,3), fail_reason varchar(200),
  idempotency_key varchar(64) NOT NULL UNIQUE, CHECK (end_at > start_at),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_storage_plans_mode CHECK (mode IN ('CHARGE','DISCHARGE')),
  CONSTRAINT ck_storage_plans_status CHECK (status IN ('PENDING','SENT','RUNNING','FINISHED','FAILED','CANCELLED')),
  CONSTRAINT fk_storage_plans_node_id FOREIGN KEY (node_id) REFERENCES power_nodes (id)
);

CREATE INDEX ix_power_nodes_device_id ON power_nodes (device_id);
CREATE INDEX ix_power_links_to_node_id ON power_links (to_node_id);
CREATE INDEX ix_power_point_maps_point_id ON power_point_maps (point_id);
CREATE INDEX ix_storage_plans_node_id ON storage_plans (node_id);
CREATE INDEX ix_storage_plans_command_id ON storage_plans (command_id);
