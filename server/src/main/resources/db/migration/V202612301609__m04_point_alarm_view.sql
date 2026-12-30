-- 现在还在超限的测点，接线图标红用。规则停用、删掉后不算。
CREATE VIEW v_point_alarm AS
SELECT DISTINCT substring(s.source_signal_no FROM '^R[0-9]+-P([0-9]+)-')::bigint AS point_id
FROM alarm_signals s JOIN event_rules r ON r.id = s.rule_id AND r.enabled AND r.deleted_at IS NULL
WHERE s.source = 'M04' AND s.recovered_at IS NULL AND s.source_signal_no ~ '^R[0-9]+-P[0-9]+-';
