-- M08 安防。草案见 docs/02 第 2.5 节。

CREATE TABLE cameras (                     -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  device_id bigint NOT NULL, channel_no varchar(40) NOT NULL, stream_id varchar(80),
  ptz boolean NOT NULL DEFAULT false, view_direction varchar(40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX uk_cameras_device ON cameras (device_id) WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX uk_cameras_channel ON cameras (channel_no) WHERE deleted_at IS NULL;

CREATE TABLE ai_algorithms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(40) NOT NULL UNIQUE, name varchar(60) NOT NULL, model_id bigint,
  threshold numeric(5,4) NOT NULL, enabled boolean NOT NULL DEFAULT false, updated_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE camera_algorithms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  camera_id bigint NOT NULL, algorithm_id bigint NOT NULL, region jsonb, UNIQUE (camera_id, algorithm_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_camera_algorithms_camera_id FOREIGN KEY (camera_id) REFERENCES cameras (id),
  CONSTRAINT fk_camera_algorithms_algorithm_id FOREIGN KEY (algorithm_id) REFERENCES ai_algorithms (id)
);

CREATE TABLE recognition_records (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_record_no varchar(80) NOT NULL UNIQUE, camera_id bigint NOT NULL, algorithm_id bigint NOT NULL,
  camera_name_snapshot varchar(80) NOT NULL, location_snapshot varchar(160),
  result_code varchar(40) NOT NULL, confidence numeric(5,4), box jsonb, snapshot_file_id bigint,
  captured_at timestamptz NOT NULL, received_at timestamptz NOT NULL, signal_id bigint,
  review_result varchar(16), reviewed_by bigint,         -- CORRECT / WRONG，用来算准确率
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_recognition_records_review_result CHECK (review_result IN ('CORRECT','WRONG')),
  CONSTRAINT fk_recognition_records_camera_id FOREIGN KEY (camera_id) REFERENCES cameras (id),
  CONSTRAINT fk_recognition_records_algorithm_id FOREIGN KEY (algorithm_id) REFERENCES ai_algorithms (id)
);

CREATE INDEX ix_recognition_records_time ON recognition_records (captured_at DESC);

CREATE TABLE perimeter_zones (             -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(20) NOT NULL, name varchar(60) NOT NULL, device_id bigint, camera_id bigint,
  polygon jsonb, armed boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_perimeter_zones_camera_id FOREIGN KEY (camera_id) REFERENCES cameras (id)
);

CREATE UNIQUE INDEX uk_perimeter_zones ON perimeter_zones (code) WHERE deleted_at IS NULL;

CREATE TABLE video_view_logs (             -- 只增不改
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL, real_name_snapshot varchar(40) NOT NULL, camera_id bigint NOT NULL,
  camera_name_snapshot varchar(80) NOT NULL, view_type varchar(12) NOT NULL,   -- LIVE / PLAYBACK
  started_at timestamptz NOT NULL, ended_at timestamptz, event_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_video_view_logs_view_type CHECK (view_type IN ('LIVE','PLAYBACK')),
  CONSTRAINT fk_video_view_logs_camera_id FOREIGN KEY (camera_id) REFERENCES cameras (id)
);

CREATE INDEX ix_ai_algorithms_model_id ON ai_algorithms (model_id);
CREATE INDEX ix_camera_algorithms_algorithm_id ON camera_algorithms (algorithm_id);
CREATE INDEX ix_recognition_records_camera_id ON recognition_records (camera_id);
CREATE INDEX ix_recognition_records_algorithm_id ON recognition_records (algorithm_id);
CREATE INDEX ix_recognition_records_snapshot_file_id ON recognition_records (snapshot_file_id);
CREATE INDEX ix_recognition_records_signal_id ON recognition_records (signal_id);
CREATE INDEX ix_perimeter_zones_device_id ON perimeter_zones (device_id);
CREATE INDEX ix_perimeter_zones_camera_id ON perimeter_zones (camera_id);
CREATE INDEX ix_video_view_logs_user_id ON video_view_logs (user_id);
CREATE INDEX ix_video_view_logs_camera_id ON video_view_logs (camera_id);
CREATE INDEX ix_video_view_logs_event_id ON video_view_logs (event_id);
