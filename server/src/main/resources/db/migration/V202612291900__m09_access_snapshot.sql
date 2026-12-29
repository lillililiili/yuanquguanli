-- 通行记录补两列快照：当时的车位、补登记人姓名。以后车位改号、人员改名，旧记录不变。
ALTER TABLE access_records ADD COLUMN space_no_snapshot varchar(16), ADD COLUMN manual_by_name_snapshot varchar(40);
CREATE INDEX ix_access_records_subject_time ON access_records (subject_type, passed_at DESC);
CREATE INDEX ix_access_records_plate ON access_records (plate_no, passed_at DESC) WHERE plate_no IS NOT NULL;
CREATE INDEX ix_visitor_bookings_start ON visitor_bookings (visit_start DESC);
