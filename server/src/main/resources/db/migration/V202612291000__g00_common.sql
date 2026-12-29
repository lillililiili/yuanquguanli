-- G00 公共底座。草案见 docs/02 第 2.5 节。

CREATE TABLE files (                       -- 照片和附件，文件本体在 MinIO
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  biz_type varchar(32) NOT NULL,           -- event / work_order / camera_snapshot / report
  biz_id bigint,                           -- 先上传后保存时为空，超过 24 小时未绑定自动清理
  file_name varchar(200) NOT NULL, mime_type varchar(100) NOT NULL,
  size_bytes bigint NOT NULL, sha256 char(64) NOT NULL,
  storage_key varchar(300) NOT NULL UNIQUE,
  uploaded_by bigint NOT NULL, taken_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_files_biz ON files (biz_type, biz_id);
