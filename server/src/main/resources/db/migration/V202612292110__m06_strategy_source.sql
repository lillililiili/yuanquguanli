-- 削峰方案是哪个算法服务报的、它那边的编号；重发的靠这个认出来
ALTER TABLE peak_strategies ADD COLUMN source varchar(40), ADD COLUMN source_no varchar(40), ADD COLUMN model_name_snapshot varchar(80),
  ADD CONSTRAINT uk_peak_strategies_source UNIQUE (source, source_no);
