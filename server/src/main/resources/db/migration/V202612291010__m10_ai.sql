-- M10 智能分析。草案见 docs/02 第 2.5 节。

CREATE TABLE ai_models (                   -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(80) NOT NULL, kind varchar(12) NOT NULL,   -- DETECT / FORECAST / DIAGNOSE / CHAT
  provider varchar(40), base_url varchar(300), model_code varchar(100), version varchar(40) NOT NULL,
  api_key_encrypted text, status varchar(16) NOT NULL DEFAULT 'UNCONFIGURED',
  last_tested_at timestamptz, last_test_error varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_ai_models_kind CHECK (kind IN ('DETECT','FORECAST','DIAGNOSE','CHAT')),
  CONSTRAINT ck_ai_models_status CHECK (status IN ('UNCONFIGURED','NEED_KEY','UNTESTED','TESTED','ENABLED','TEST_FAILED'))
);

CREATE UNIQUE INDEX uk_ai_models ON ai_models (name, version) WHERE deleted_at IS NULL;

CREATE TABLE ai_model_evaluations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model_id bigint NOT NULL, dataset_name varchar(100) NOT NULL, sample_count int NOT NULL CHECK (sample_count > 0),
  metric varchar(30) NOT NULL, metric_value numeric(10,5) NOT NULL, evaluated_at timestamptz NOT NULL, report_file_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_ai_model_evaluations_model_id FOREIGN KEY (model_id) REFERENCES ai_models (id)
);

CREATE TABLE ai_call_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  model_id bigint NOT NULL, model_name_snapshot varchar(80) NOT NULL, scene varchar(30) NOT NULL,
  user_id bigint, biz_type varchar(20), biz_id bigint, input_tokens int, output_tokens int,
  duration_ms int, succeeded boolean NOT NULL, error varchar(300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_ai_call_logs_model_id FOREIGN KEY (model_id) REFERENCES ai_models (id)
);

CREATE TABLE chat_sessions (               -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL, title varchar(80) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id bigint NOT NULL, role varchar(12) NOT NULL, content text NOT NULL,
  sources jsonb,                           -- 用了哪些数据、数据时间、页面链接
  call_log_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_chat_messages_session_id FOREIGN KEY (session_id) REFERENCES chat_sessions (id),
  CONSTRAINT fk_chat_messages_call_log_id FOREIGN KEY (call_log_id) REFERENCES ai_call_logs (id)
);

CREATE TABLE reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type varchar(12) NOT NULL, report_date date NOT NULL, version int NOT NULL, content jsonb NOT NULL,
  data_until timestamptz NOT NULL, created_by bigint, file_id bigint, UNIQUE (type, report_date, version),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_reports_type CHECK (type IN ('DAILY','WEEKLY','MONTHLY'))
);

CREATE INDEX ix_ai_model_evaluations_model_id ON ai_model_evaluations (model_id);
CREATE INDEX ix_ai_model_evaluations_report_file_id ON ai_model_evaluations (report_file_id);
CREATE INDEX ix_ai_call_logs_model_id ON ai_call_logs (model_id);
CREATE INDEX ix_ai_call_logs_user_id ON ai_call_logs (user_id);
CREATE INDEX ix_chat_sessions_user_id ON chat_sessions (user_id);
CREATE INDEX ix_chat_messages_session_id ON chat_messages (session_id);
CREATE INDEX ix_chat_messages_call_log_id ON chat_messages (call_log_id);
CREATE INDEX ix_reports_file_id ON reports (file_id);
