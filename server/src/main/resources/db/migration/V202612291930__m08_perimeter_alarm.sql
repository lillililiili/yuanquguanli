-- 周界正在报警时记下告警编号，恢复时清空。重启后也知道哪些还没恢复
ALTER TABLE perimeter_zones ADD COLUMN alarm_signal_no varchar(80), ADD COLUMN alarm_at timestamptz;
-- 今日识别数和每个算法最近一次结果
CREATE INDEX ix_recognition_records_algorithm_time ON recognition_records (algorithm_id, captured_at DESC);
