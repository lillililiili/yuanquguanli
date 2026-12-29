-- M06 能源与碳。草案见 docs/02 第 2.5 节。

CREATE TABLE energy_meters (               -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_no varchar(40) NOT NULL, name varchar(80) NOT NULL, device_id bigint NOT NULL,
  parent_meter_id bigint, scope varchar(16) NOT NULL,   -- PARK 总表 / BUILDING / FLOOR / CATEGORY
  category varchar(16), building_id bigint, floor_id bigint, ratio numeric(10,2) NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_energy_meters_scope CHECK (scope IN ('PARK','BUILDING','FLOOR','CATEGORY')),
  CONSTRAINT ck_energy_meters_category CHECK (category IN ('HVAC','LIGHTING','POWER','OTHER')),
  CONSTRAINT fk_energy_meters_parent_meter_id FOREIGN KEY (parent_meter_id) REFERENCES energy_meters (id)
);

CREATE UNIQUE INDEX uk_energy_meters_no ON energy_meters (meter_no) WHERE deleted_at IS NULL;

CREATE TABLE energy_hourly (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_id bigint NOT NULL, hour_start timestamptz NOT NULL, energy_kwh numeric(14,4),
  max_kw numeric(12,3), avg_kw numeric(12,3), quality varchar(16) NOT NULL,
  category_snapshot varchar(16), building_id_snapshot bigint, building_name_snapshot varchar(60),
  UNIQUE (meter_id, hour_start),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_energy_hourly_quality CHECK (quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING')),
  CONSTRAINT fk_energy_hourly_meter_id FOREIGN KEY (meter_id) REFERENCES energy_meters (id)
);

CREATE TABLE energy_daily (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_id bigint NOT NULL, stat_date date NOT NULL, energy_kwh numeric(14,4), max_kw numeric(12,3),
  quality varchar(16) NOT NULL, category_snapshot varchar(16), building_id_snapshot bigint,
  building_name_snapshot varchar(60), carbon_factor_snapshot numeric(8,5), carbon_kg numeric(14,4),
  UNIQUE (meter_id, stat_date),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_energy_daily_quality CHECK (quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING')),
  CONSTRAINT fk_energy_daily_meter_id FOREIGN KEY (meter_id) REFERENCES energy_meters (id)
);

CREATE TABLE load_limits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  limit_kw numeric(12,3) NOT NULL, valid_from timestamptz NOT NULL UNIQUE, set_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE load_forecasts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_no varchar(40) NOT NULL, target_time timestamptz NOT NULL, forecast_kw numeric(12,3) NOT NULL,
  model_id bigint, model_name_snapshot varchar(80), generated_at timestamptz NOT NULL,
  UNIQUE (batch_no, target_time),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE peak_strategies (             -- 削峰方案
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title varchar(120) NOT NULL, actions jsonb NOT NULL, start_at timestamptz NOT NULL, end_at timestamptz NOT NULL,
  forecast_peak_kw_snapshot numeric(12,3), limit_kw_snapshot numeric(12,3), expected_cut_kw numeric(12,3),
  actual_cut_kw numeric(12,3), status varchar(16) NOT NULL, adopted_by bigint, adopted_at timestamptz,
  CHECK (end_at > start_at),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_peak_strategies_status CHECK (status IN ('SUGGESTED','ADOPTED','RUNNING','FINISHED','EXPIRED'))
);

CREATE TABLE carbon_factors (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  energy_type varchar(16) NOT NULL, factor numeric(8,5) NOT NULL, valid_from date NOT NULL,
  source varchar(120) NOT NULL, UNIQUE (energy_type, valid_from),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE carbon_targets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period varchar(8) NOT NULL UNIQUE,       -- 2026 或 2026-12
  target_t numeric(12,3) NOT NULL, set_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_energy_meters_device_id ON energy_meters (device_id);
CREATE INDEX ix_energy_meters_parent_meter_id ON energy_meters (parent_meter_id);
CREATE INDEX ix_energy_meters_building_id ON energy_meters (building_id);
CREATE INDEX ix_energy_meters_floor_id ON energy_meters (floor_id);
CREATE INDEX ix_load_forecasts_model_id ON load_forecasts (model_id);
