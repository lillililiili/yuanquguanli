-- M04 事件。草案见 docs/02 第 2.5 节。

CREATE TABLE event_rules (                 -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(80) NOT NULL, category varchar(16) NOT NULL, level varchar(16) NOT NULL,
  condition jsonb NOT NULL, duration_seconds int NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true, version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_event_rules_category CHECK (category IN ('SECURITY','FIRE','ENERGY','DEVICE','ENVIRONMENT','ACCESS')),
  CONSTRAINT ck_event_rules_level CHECK (level IN ('URGENT','IMPORTANT','NORMAL'))
);

CREATE UNIQUE INDEX uk_event_rules_name ON event_rules (name) WHERE deleted_at IS NULL;

CREATE TABLE alarm_signals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source varchar(20) NOT NULL, source_signal_no varchar(80) NOT NULL,
  device_id bigint, rule_id bigint, content varchar(300) NOT NULL,
  value_num numeric(16,4), threshold_num numeric(16,4), unit varchar(16),
  occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
  recovered_at timestamptz, event_id bigint,
  UNIQUE (source, source_signal_no),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_alarm_signals_rule_id FOREIGN KEY (rule_id) REFERENCES event_rules (id)
);

CREATE TABLE events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_no varchar(32) NOT NULL UNIQUE, title varchar(120) NOT NULL,
  category varchar(16) NOT NULL, level varchar(16) NOT NULL, source varchar(20) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'PENDING_ANALYSIS' CHECK (status IN (
    'PENDING_ANALYSIS','PENDING_NOTIFY','PENDING_DISPATCH','PENDING_ACCEPT','EN_ROUTE',
    'HANDLING','PENDING_REVIEW','PENDING_ARCHIVE','ARCHIVED')),
  dedup_key varchar(120) NOT NULL,         -- 设备 + 规则，用来合并重复告警
  signal_count int NOT NULL DEFAULT 1,
  device_id bigint, building_id bigint, floor_id bigint, room_id bigint,
  device_name_snapshot varchar(80), asset_no_snapshot varchar(40),
  building_name_snapshot varchar(60), floor_name_snapshot varchar(20), room_name_snapshot varchar(60),
  trigger_value_snapshot numeric(16,4), threshold_snapshot numeric(16,4), unit_snapshot varchar(16),
  rule_version_snapshot int,
  assignee_id bigint, assignee_name_snapshot varchar(40), assignee_dept_snapshot varchar(60),
  occurred_at timestamptz NOT NULL, dispatched_at timestamptz, handled_at timestamptz,
  reviewed_at timestamptz, reviewed_by bigint, review_comment varchar(500),
  archived_at timestamptz, archived_by bigint, handle_result varchar(1000),
  close_type varchar(16) CHECK (close_type IN ('HANDLED','FALSE_ALARM')),   -- 归档时填
  false_alarm_reason varchar(300), return_count int NOT NULL DEFAULT 0,     -- 复核退回次数
  version int NOT NULL DEFAULT 0, idempotency_key varchar(64) UNIQUE,
  CHECK ((status = 'ARCHIVED') = (close_type IS NOT NULL)),
  CHECK (close_type <> 'FALSE_ALARM' OR false_alarm_reason IS NOT NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_events_category CHECK (category IN ('SECURITY','FIRE','ENERGY','DEVICE','ENVIRONMENT','ACCESS')),
  CONSTRAINT ck_events_level CHECK (level IN ('URGENT','IMPORTANT','NORMAL')),
  CONSTRAINT ck_events_source CHECK (source IN ('RULE','SUBSYSTEM','MODEL','MANUAL'))
);

CREATE UNIQUE INDEX uk_events_open ON events (dedup_key) WHERE status <> 'ARCHIVED';

CREATE INDEX ix_events_list ON events (status, occurred_at DESC);

CREATE INDEX ix_events_assignee ON events (assignee_id, status);

CREATE TABLE event_analyses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id bigint NOT NULL, version int NOT NULL, risk_level varchar(16) NOT NULL,
  risk_score numeric(5,2), summary varchar(1000) NOT NULL, causes jsonb, suggestions jsonb,
  source varchar(16) NOT NULL,             -- MANUAL / MODEL
  model_id bigint, model_name_snapshot varchar(80), confirmed_by bigint, confirmed_at timestamptz,
  UNIQUE (event_id, version),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_event_analyses_risk_level CHECK (risk_level IN ('HIGH','MEDIUM','LOW')),
  CONSTRAINT ck_event_analyses_source CHECK (source IN ('MANUAL','MODEL')),
  CONSTRAINT fk_event_analyses_event_id FOREIGN KEY (event_id) REFERENCES events (id)
);

CREATE TABLE event_timelines (             -- 只增不改
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id bigint NOT NULL, from_status varchar(24), to_status varchar(24) NOT NULL,
  action varchar(40) NOT NULL, content varchar(1000), operator_id bigint,
  operator_name_snapshot varchar(40) NOT NULL, happened_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_event_timelines_event_id FOREIGN KEY (event_id) REFERENCES events (id)
);

CREATE INDEX ix_event_timelines ON event_timelines (event_id, happened_at);

CREATE TABLE event_linkages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id bigint NOT NULL, action varchar(40) NOT NULL, target_name varchar(80),
  device_id bigint, status varchar(16) NOT NULL, executed_at timestamptz, fail_reason varchar(200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_event_linkages_status CHECK (status IN ('PENDING','SUCCEEDED','FAILED','NOT_CONNECTED')),
  CONSTRAINT fk_event_linkages_event_id FOREIGN KEY (event_id) REFERENCES events (id)
);

CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  biz_type varchar(20) NOT NULL, biz_id bigint NOT NULL, receiver_id bigint NOT NULL,
  receiver_name_snapshot varchar(40) NOT NULL, channel varchar(16) NOT NULL,
  title varchar(120) NOT NULL, content varchar(500) NOT NULL,
  status varchar(16) NOT NULL, sent_at timestamptz, read_at timestamptz, fail_reason varchar(200),
  UNIQUE (biz_type, biz_id, receiver_id, channel, title),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_notifications_channel CHECK (channel IN ('IN_APP','SMS')),
  CONSTRAINT ck_notifications_status CHECK (status IN ('PENDING','SENT','FAILED'))
);

ALTER TABLE alarm_signals ADD CONSTRAINT fk_alarm_signals_event_id FOREIGN KEY (event_id) REFERENCES events (id);
CREATE INDEX ix_alarm_signals_device_id ON alarm_signals (device_id);
CREATE INDEX ix_alarm_signals_rule_id ON alarm_signals (rule_id);
CREATE INDEX ix_alarm_signals_event_id ON alarm_signals (event_id);
CREATE INDEX ix_events_device_id ON events (device_id);
CREATE INDEX ix_events_building_id ON events (building_id);
CREATE INDEX ix_events_floor_id ON events (floor_id);
CREATE INDEX ix_events_room_id ON events (room_id);
CREATE INDEX ix_event_analyses_model_id ON event_analyses (model_id);
CREATE INDEX ix_event_timelines_operator_id ON event_timelines (operator_id);
CREATE INDEX ix_event_linkages_event_id ON event_linkages (event_id);
CREATE INDEX ix_event_linkages_device_id ON event_linkages (device_id);
CREATE INDEX ix_notifications_receiver_id ON notifications (receiver_id);
