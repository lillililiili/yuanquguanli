-- M05 工单。草案见 docs/02 第 2.5 节。

CREATE TABLE maintenance_plans (           -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(80) NOT NULL, device_id bigint NOT NULL, content varchar(500) NOT NULL,
  cycle_days int NOT NULL CHECK (cycle_days > 0), next_due_on date NOT NULL,
  default_assignee_id bigint, enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX uk_maintenance_plans ON maintenance_plans (device_id, name) WHERE deleted_at IS NULL;

CREATE TABLE work_orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_no varchar(32) NOT NULL UNIQUE, type varchar(24) NOT NULL, title varchar(120) NOT NULL,
  content varchar(1000),
  status varchar(16) NOT NULL DEFAULT 'PENDING_ACCEPT' CHECK (status IN (
    'PENDING_ACCEPT','PROCESSING','COMPLETED','CLOSED')),
  event_id bigint, event_no_snapshot varchar(32), plan_id bigint, plan_due_on date,
  device_id bigint, device_name_snapshot varchar(80), asset_no_snapshot varchar(40),
  building_id bigint, location_snapshot varchar(160),
  assignee_id bigint NOT NULL, assignee_name_snapshot varchar(40) NOT NULL, assignee_dept_snapshot varchar(60),
  dispatched_by bigint, accepted_at timestamptz, arrived_at timestamptz,
  submitted_at timestamptz, completed_at timestamptz, closed_at timestamptz, close_reason varchar(300),
  result varchar(1000), version int NOT NULL DEFAULT 0, idempotency_key varchar(64) NOT NULL UNIQUE,
  CHECK (status <> 'CLOSED' OR close_reason IS NOT NULL),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_work_orders_type CHECK (type IN ('EVENT','PREDICTIVE','PLANNED','INSPECTION')),
  CONSTRAINT fk_work_orders_plan_id FOREIGN KEY (plan_id) REFERENCES maintenance_plans (id)
);

CREATE UNIQUE INDEX uk_work_orders_open_event ON work_orders (event_id)
  WHERE event_id IS NOT NULL AND status IN ('PENDING_ACCEPT','PROCESSING');

CREATE UNIQUE INDEX uk_work_orders_plan ON work_orders (plan_id, plan_due_on) WHERE plan_id IS NOT NULL;

CREATE INDEX ix_work_orders_assignee ON work_orders (assignee_id, status);

CREATE TABLE work_order_logs (             -- 只增不改，改派也记在这里
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  work_order_id bigint NOT NULL, action varchar(40) NOT NULL, content varchar(1000),
  operator_id bigint, operator_name_snapshot varchar(40) NOT NULL,
  happened_at timestamptz NOT NULL,        -- 现场实际时间
  idempotency_key varchar(64) UNIQUE,       -- 手机断网补传时防重复
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_work_order_logs_work_order_id FOREIGN KEY (work_order_id) REFERENCES work_orders (id)
);

CREATE INDEX ix_maintenance_plans_default_assignee_id ON maintenance_plans (default_assignee_id);
CREATE INDEX ix_work_orders_device_id ON work_orders (device_id);
CREATE INDEX ix_work_orders_building_id ON work_orders (building_id);
CREATE INDEX ix_work_order_logs_work_order_id ON work_order_logs (work_order_id);
CREATE INDEX ix_work_order_logs_operator_id ON work_order_logs (operator_id);
