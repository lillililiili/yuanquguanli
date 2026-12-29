-- M03 设备接入。草案见 docs/02 第 2.5 节。

CREATE TABLE gateways (                    -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(40) NOT NULL, name varchar(60) NOT NULL, subsystem_id bigint NOT NULL,
  secret_hash varchar(200) NOT NULL, last_seen_at timestamptz, online boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX uk_gateways_code ON gateways (code) WHERE deleted_at IS NULL;

CREATE TABLE device_states (               -- 每台设备一条
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id bigint NOT NULL UNIQUE, gateway_id bigint,
  connection varchar(16) NOT NULL DEFAULT 'UNKNOWN',    -- ONLINE / OFFLINE / UNKNOWN
  open_alarm_count int NOT NULL DEFAULT 0 CHECK (open_alarm_count >= 0),
  open_repair_count int NOT NULL DEFAULT 0 CHECK (open_repair_count >= 0),
  display_status varchar(16) NOT NULL DEFAULT 'UNKNOWN', last_collected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_device_states_connection CHECK (connection IN ('ONLINE','OFFLINE','UNKNOWN')),
  CONSTRAINT ck_device_states_display_status CHECK (display_status IN ('ONLINE','OFFLINE','ALARM','REPAIRING','UNKNOWN')),
  CONSTRAINT fk_device_states_gateway_id FOREIGN KEY (gateway_id) REFERENCES gateways (id)
);

CREATE TABLE point_latest (                -- 每个测点最新一条
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  point_id bigint NOT NULL UNIQUE, device_id bigint NOT NULL,
  value_num numeric(16,4), value_text varchar(60), quality varchar(16) NOT NULL,
  collected_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_point_latest_quality CHECK (quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING'))
);

CREATE TABLE point_readings (              -- 按天分区，不设 id 主键
  point_id bigint NOT NULL, collected_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
  value_num numeric(16,4), value_text varchar(60), quality varchar(16) NOT NULL,
  PRIMARY KEY (point_id, collected_at),     -- 补传重复的数据在这里挡住
  CONSTRAINT ck_point_readings_quality CHECK (quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING'))
) PARTITION BY RANGE (collected_at);

CREATE TABLE point_hourly (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  point_id bigint NOT NULL, hour_start timestamptz NOT NULL,
  avg_value numeric(16,4), min_value numeric(16,4), max_value numeric(16,4),
  last_value numeric(16,4), good_count int NOT NULL, expected_count int NOT NULL,
  UNIQUE (point_id, hour_start),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE device_commands (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  command_no varchar(32) NOT NULL UNIQUE, device_id bigint NOT NULL,
  command varchar(40) NOT NULL, params jsonb, reason varchar(200) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PENDING',
  requested_by bigint NOT NULL, requested_by_snapshot varchar(40) NOT NULL,
  sent_at timestamptz, acked_at timestamptz, fail_reason varchar(200),
  source_type varchar(20), source_id bigint,            -- 由储能计划等触发时填写
  idempotency_key varchar(64) NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_device_commands_status CHECK (status IN ('PENDING','SENT','SUCCEEDED','FAILED','TIMEOUT'))
);

CREATE INDEX ix_gateways_subsystem_id ON gateways (subsystem_id);
CREATE INDEX ix_device_states_gateway_id ON device_states (gateway_id);
CREATE INDEX ix_point_latest_device_id ON point_latest (device_id);
CREATE INDEX ix_device_commands_device_id ON device_commands (device_id);
CREATE INDEX ix_device_commands_source_id ON device_commands (source_id);
