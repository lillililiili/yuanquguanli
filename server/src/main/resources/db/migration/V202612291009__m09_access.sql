-- M09 通行。草案见 docs/02 第 2.5 节。

CREATE TABLE gates (                       -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(20) NOT NULL, name varchar(60) NOT NULL, type varchar(12) NOT NULL,   -- PERSON / VEHICLE
  device_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_gates_type CHECK (type IN ('PERSON','VEHICLE'))
);

CREATE UNIQUE INDEX uk_gates_code ON gates (code) WHERE deleted_at IS NULL;

CREATE TABLE people (                      -- 软删除；园区员工和长期驻场人员
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_no varchar(40) NOT NULL, name varchar(40) NOT NULL, department varchar(60), phone varchar(20),
  type varchar(16) NOT NULL, user_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX uk_people_no ON people (person_no) WHERE deleted_at IS NULL;

CREATE TABLE vehicles (                    -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plate_no varchar(16) NOT NULL, person_id bigint, type varchar(16) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_vehicles_person_id FOREIGN KEY (person_id) REFERENCES people (id)
);

CREATE UNIQUE INDEX uk_vehicles_plate ON vehicles (plate_no) WHERE deleted_at IS NULL;

CREATE TABLE visitor_bookings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_no varchar(32) NOT NULL UNIQUE, visitor_name varchar(40) NOT NULL, visitor_phone varchar(20) NOT NULL,
  company varchar(100), host_user_id bigint NOT NULL, host_name_snapshot varchar(40) NOT NULL,
  host_dept_snapshot varchar(60), reason varchar(200) NOT NULL, plate_no varchar(16),
  visit_start timestamptz NOT NULL, visit_end timestamptz NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN (
    'PENDING','APPROVED','REJECTED','ARRIVED','LEFT','NO_SHOW')),
  approved_by bigint, approved_at timestamptz, reject_reason varchar(200),
  parking_space_id bigint, parking_status varchar(16) NOT NULL DEFAULT 'NONE',
  arrived_at timestamptz, left_at timestamptz, idempotency_key varchar(64) NOT NULL UNIQUE,
  CHECK (visit_end > visit_start), CHECK (status <> 'REJECTED' OR reject_reason IS NOT NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_visitor_bookings_parking_status CHECK (parking_status IN ('NONE','ASSIGNED','RELEASED'))
);

CREATE UNIQUE INDEX uk_visitor_bookings_active ON visitor_bookings (visitor_phone, visit_start)
  WHERE status IN ('PENDING','APPROVED','ARRIVED');

CREATE TABLE visitor_permits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id bigint NOT NULL UNIQUE, status varchar(16) NOT NULL DEFAULT 'NOT_ISSUED', qr_token_hash char(64),
  gate_ids jsonb, valid_from timestamptz, valid_to timestamptz, revoked_at timestamptz, revoke_reason varchar(100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_visitor_permits_status CHECK (status IN ('NOT_ISSUED','ACTIVE','REVOKED')),
  CONSTRAINT fk_visitor_permits_booking_id FOREIGN KEY (booking_id) REFERENCES visitor_bookings (id)
);

CREATE TABLE access_records (              -- 只增不改
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source varchar(20) NOT NULL, source_record_no varchar(80) NOT NULL,
  gate_id bigint NOT NULL, gate_name_snapshot varchar(60) NOT NULL,
  direction varchar(4) NOT NULL, subject_type varchar(12) NOT NULL,     -- PERSON / VEHICLE
  person_id bigint, booking_id bigint, name_snapshot varchar(40), department_snapshot varchar(60), plate_no varchar(16),
  method varchar(20) NOT NULL, result varchar(12) NOT NULL, deny_reason varchar(100),
  passed_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
  manual_by bigint, manual_reason varchar(200),
  UNIQUE (source, source_record_no), CHECK (method <> 'MANUAL' OR (manual_by IS NOT NULL AND manual_reason IS NOT NULL)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_access_records_direction CHECK (direction IN ('IN','OUT')),
  CONSTRAINT ck_access_records_subject_type CHECK (subject_type IN ('PERSON','VEHICLE')),
  CONSTRAINT ck_access_records_method CHECK (method IN ('FACE','CARD','PLATE','VISITOR_QR','MANUAL')),
  CONSTRAINT ck_access_records_result CHECK (result IN ('PASSED','DENIED','ALARM')),
  CONSTRAINT fk_access_records_gate_id FOREIGN KEY (gate_id) REFERENCES gates (id),
  CONSTRAINT fk_access_records_person_id FOREIGN KEY (person_id) REFERENCES people (id),
  CONSTRAINT fk_access_records_booking_id FOREIGN KEY (booking_id) REFERENCES visitor_bookings (id)
);

CREATE INDEX ix_access_records_time ON access_records (passed_at DESC);

CREATE TABLE access_hourly (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  gate_id bigint NOT NULL, hour_start timestamptz NOT NULL, subject_type varchar(12) NOT NULL,
  in_count int NOT NULL, out_count int NOT NULL, denied_count int NOT NULL,
  UNIQUE (gate_id, hour_start, subject_type),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_access_hourly_subject_type CHECK (subject_type IN ('PERSON','VEHICLE')),
  CONSTRAINT fk_access_hourly_gate_id FOREIGN KEY (gate_id) REFERENCES gates (id)
);

CREATE TABLE leave_forecasts (             -- 离园预测
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  batch_no varchar(40) NOT NULL, target_time timestamptz NOT NULL, subject_type varchar(12) NOT NULL,
  forecast_count int NOT NULL, model_id bigint, generated_at timestamptz NOT NULL,
  UNIQUE (batch_no, target_time, subject_type),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_leave_forecasts_subject_type CHECK (subject_type IN ('PERSON','VEHICLE'))
);

CREATE TABLE parking_spaces (              -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  space_no varchar(16) NOT NULL, zone varchar(8) NOT NULL, has_charger boolean NOT NULL DEFAULT false,
  usage_type varchar(16) NOT NULL, status varchar(12) NOT NULL DEFAULT 'FREE',   -- FREE / OCCUPIED / RESERVED
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_parking_spaces_status CHECK (status IN ('FREE','OCCUPIED','RESERVED')),
  CONSTRAINT ck_parking_spaces_usage_type CHECK (usage_type IN ('GENERAL','VISITOR','LONG_TERM'))
);

CREATE UNIQUE INDEX uk_parking_spaces ON parking_spaces (space_no) WHERE deleted_at IS NULL;

CREATE TABLE parking_sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plate_no varchar(16) NOT NULL, space_id bigint, space_no_snapshot varchar(16), zone_snapshot varchar(8),
  booking_id bigint, entered_at timestamptz NOT NULL, left_at timestamptz,
  entry_gate_name_snapshot varchar(60), exit_gate_name_snapshot varchar(60),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_parking_sessions_space_id FOREIGN KEY (space_id) REFERENCES parking_spaces (id),
  CONSTRAINT fk_parking_sessions_booking_id FOREIGN KEY (booking_id) REFERENCES visitor_bookings (id)
);

CREATE UNIQUE INDEX uk_parking_sessions_now ON parking_sessions (plate_no) WHERE left_at IS NULL;

CREATE INDEX ix_gates_device_id ON gates (device_id);
CREATE INDEX ix_people_user_id ON people (user_id);
CREATE INDEX ix_vehicles_person_id ON vehicles (person_id);
ALTER TABLE visitor_bookings ADD CONSTRAINT fk_visitor_bookings_parking_space_id FOREIGN KEY (parking_space_id) REFERENCES parking_spaces (id);
CREATE INDEX ix_visitor_bookings_host_user_id ON visitor_bookings (host_user_id);
CREATE INDEX ix_visitor_bookings_parking_space_id ON visitor_bookings (parking_space_id);
CREATE INDEX ix_access_records_gate_id ON access_records (gate_id);
CREATE INDEX ix_access_records_person_id ON access_records (person_id);
CREATE INDEX ix_access_records_booking_id ON access_records (booking_id);
CREATE INDEX ix_leave_forecasts_model_id ON leave_forecasts (model_id);
CREATE INDEX ix_parking_sessions_space_id ON parking_sessions (space_id);
CREATE INDEX ix_parking_sessions_booking_id ON parking_sessions (booking_id);
