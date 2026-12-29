-- M01 账号与系统。草案见 docs/02 第 2.5 节。

CREATE TABLE departments (                 -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name varchar(60) NOT NULL, parent_id bigint, sort_no int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_departments_parent_id FOREIGN KEY (parent_id) REFERENCES departments (id)
);

CREATE UNIQUE INDEX uk_departments_name ON departments (coalesce(parent_id,0), name) WHERE deleted_at IS NULL;

CREATE TABLE roles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code varchar(32) NOT NULL UNIQUE, name varchar(30) NOT NULL UNIQUE,
  data_scope varchar(16) NOT NULL,           -- ALL / OWN（只看本人负责的）
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_roles_data_scope CHECK (data_scope IN ('ALL','OWN'))
);

CREATE TABLE role_permissions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role_id bigint NOT NULL, permission_code varchar(40) NOT NULL,
  UNIQUE (role_id, permission_code),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_role_permissions_role_id FOREIGN KEY (role_id) REFERENCES roles (id)
);

CREATE TABLE users (                       -- 软删除
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username varchar(40) NOT NULL, password_hash varchar(200) NOT NULL,
  real_name varchar(40) NOT NULL, phone varchar(20),
  department_id bigint, role_id bigint NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'ENABLED',
  must_change_password boolean NOT NULL DEFAULT true,
  failed_count int NOT NULL DEFAULT 0, locked_until timestamptz, last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT ck_users_status CHECK (status IN ('ENABLED','DISABLED')),
  CONSTRAINT fk_users_department_id FOREIGN KEY (department_id) REFERENCES departments (id),
  CONSTRAINT fk_users_role_id FOREIGN KEY (role_id) REFERENCES roles (id)
);

CREATE UNIQUE INDEX uk_users_username ON users (lower(username)) WHERE deleted_at IS NULL;

CREATE TABLE user_sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL, token_hash char(64) NOT NULL UNIQUE,
  client_ip inet, user_agent varchar(300),
  expires_at timestamptz NOT NULL, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_user_sessions_user_id FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE operation_logs (              -- 只增不改
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint, username_snapshot varchar(40), real_name_snapshot varchar(40),
  role_name_snapshot varchar(30),
  module varchar(20) NOT NULL, action varchar(40) NOT NULL,
  target_type varchar(32), target_no varchar(64), detail varchar(500),
  client_ip inet, succeeded boolean NOT NULL, trace_id varchar(40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_operation_logs_user_id FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE INDEX ix_operation_logs_time ON operation_logs (created_at DESC);

CREATE TABLE system_settings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  setting_key varchar(60) NOT NULL UNIQUE, setting_value jsonb NOT NULL, updated_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_system_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (id)
);

CREATE INDEX ix_departments_parent_id ON departments (parent_id);
CREATE INDEX ix_users_department_id ON users (department_id);
CREATE INDEX ix_users_role_id ON users (role_id);
CREATE INDEX ix_user_sessions_user_id ON user_sessions (user_id);
CREATE INDEX ix_operation_logs_user_id ON operation_logs (user_id);
