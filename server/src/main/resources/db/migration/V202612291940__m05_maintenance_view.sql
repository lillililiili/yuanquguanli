-- 设备最近一次保养完成的时间，设备台账用。没保养过的设备不在里面。
CREATE VIEW v_device_maintenance AS
SELECT device_id, max(completed_at) AS last_maintained_at
FROM work_orders
WHERE device_id IS NOT NULL AND status = 'COMPLETED' AND type IN ('PLANNED', 'PREDICTIVE')
GROUP BY device_id;
