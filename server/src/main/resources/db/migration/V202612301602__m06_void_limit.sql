-- 填错的负荷上限能作废。作废前按它算的不变，作废后用前一条
ALTER TABLE load_limits ADD COLUMN voided_at timestamptz, ADD COLUMN voided_by bigint;
ALTER TABLE load_limits DROP CONSTRAINT load_limits_valid_from_key;
CREATE UNIQUE INDEX uk_load_limits_valid_from ON load_limits (valid_from) WHERE voided_at IS NULL;
