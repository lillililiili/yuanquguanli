-- 别的模块查事件和告警用，只读。没按人过滤，用的地方自己管权限。
CREATE VIEW v_events AS
SELECT id AS event_id, event_no, title, category, level, status, device_id, building_id, occurred_at, archived_at
FROM events;

CREATE VIEW v_alarm_signals AS
SELECT s.source, s.source_signal_no, s.device_id, s.event_id, e.event_no, e.status AS event_status, s.occurred_at, s.recovered_at
FROM alarm_signals s LEFT JOIN events e ON e.id = s.event_id;
