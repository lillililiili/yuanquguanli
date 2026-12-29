-- M07 收读数和执行充放电计划要用的列

-- 每个量的最新一条。补传的旧数据不改它
ALTER TABLE power_point_maps
  ADD COLUMN last_value numeric(16,4),
  ADD COLUMN last_text varchar(60),
  ADD COLUMN last_quality varchar(16),
  ADD COLUMN last_collected_at timestamptz,
  ADD CONSTRAINT ck_power_point_maps_quality CHECK (last_quality IN ('GOOD','FILLED','SPIKE_FIXED','MISSING'));

-- 这一分钟各元件的读数，例 {"12.POWER_KW":{"v":382.1,"q":"GOOD"}}。总数、小时表、电能质量都从它算，补传时能重算
ALTER TABLE power_minutely ADD COLUMN parts jsonb NOT NULL DEFAULT '{}';

-- 容量还不知道时留空（docs/01 的 Q01）
ALTER TABLE transformer_hourly ALTER COLUMN capacity_kva_snapshot DROP NOT NULL;

ALTER TABLE storage_plans
  ADD COLUMN command_no varchar(32),           -- 下发计划的指令
  ADD COLUMN acked_at timestamptz,             -- 储能系统收下计划的时间
  ADD COLUMN cancel_command_no varchar(32),    -- 有值表示正在取消
  ADD COLUMN cancel_reason varchar(200);
CREATE INDEX ix_storage_plans_start_at ON storage_plans (start_at);
