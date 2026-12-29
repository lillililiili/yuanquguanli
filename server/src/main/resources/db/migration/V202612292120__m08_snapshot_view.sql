-- 事件详情取抓拍图用，只读。信号编号和 v_alarm_signals 里来源 M08 的 source_signal_no 是同一个值
CREATE VIEW v_recognition_snapshots AS
SELECT source_record_no AS signal_no, snapshot_file_id AS file_id, box, camera_name_snapshot AS camera_name, captured_at
FROM recognition_records WHERE snapshot_file_id IS NOT NULL;
