-- 网关掉线要报告警：记着正在报的那条，连上后报恢复。没在报就是空的
ALTER TABLE gateways ADD COLUMN offline_signal_no varchar(80);

-- 每个测点最近一次读数，别的模块查现在是多少用，只读
CREATE VIEW v_point_value AS
SELECT point_id, value_num, value_text, quality, collected_at FROM point_latest;
