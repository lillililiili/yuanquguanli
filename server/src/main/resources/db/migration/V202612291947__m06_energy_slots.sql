-- 楼栋表、楼层表每 5 分钟留一条累计读数，算过去几小时的负荷用。只留 2 天
CREATE TABLE energy_slots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_id bigint NOT NULL, slot_start timestamptz NOT NULL,
  end_reading numeric(16,4) NOT NULL, end_at timestamptz NOT NULL,   -- 这 5 分钟里最后一条
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meter_id, slot_start),
  CONSTRAINT fk_energy_slots_meter_id FOREIGN KEY (meter_id) REFERENCES energy_meters (id)
);
CREATE INDEX ix_energy_slots_slot_start ON energy_slots (slot_start);
