-- M06 收电表读数、判断超限、执行削峰方案要用的列

ALTER TABLE energy_meters ADD COLUMN point_id bigint;   -- 累计电量取哪个测点
CREATE UNIQUE INDEX uk_energy_meters_point_id ON energy_meters (point_id) WHERE deleted_at IS NULL;

-- 电表报的是累计值，每小时留第一条和最后一条，用电量是两小时末尾读数之差
ALTER TABLE energy_hourly
  ADD COLUMN start_reading numeric(16,4), ADD COLUMN start_at timestamptz,
  ADD COLUMN end_reading numeric(16,4), ADD COLUMN end_at timestamptz;
CREATE INDEX ix_energy_hourly_hour_start ON energy_hourly (hour_start);
CREATE INDEX ix_energy_daily_stat_date ON energy_daily (stat_date);

-- 园区负荷超上限的记录，每次超限一条，用来给事件中心报告警和报恢复
CREATE TABLE load_alarms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  signal_no varchar(80) NOT NULL UNIQUE,
  limit_kw_snapshot numeric(12,3) NOT NULL, peak_kw numeric(12,3) NOT NULL,
  started_at timestamptz NOT NULL, recovered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uk_load_alarms_open ON load_alarms ((true)) WHERE recovered_at IS NULL;

-- 现在用的上限和碳排放因子，见 CONTEXT.md 第 1 节。上线后在“能源参数”里改
ALTER TABLE load_limits ALTER COLUMN set_by DROP NOT NULL;
INSERT INTO load_limits (limit_kw, valid_from) VALUES (900, '2020-01-01 00:00+08');
INSERT INTO carbon_factors (energy_type, factor, valid_from, source) VALUES ('ELECTRICITY', 0.5, '2020-01-01', '沿用原平台的值');
