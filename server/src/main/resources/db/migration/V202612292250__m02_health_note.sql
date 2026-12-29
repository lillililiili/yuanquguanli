-- 设备诊断模型除了打分，还会写一句要怎么处理。没问题为空
ALTER TABLE devices ADD COLUMN health_note varchar(200);
