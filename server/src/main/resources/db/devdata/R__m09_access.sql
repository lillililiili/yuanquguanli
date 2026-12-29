-- 开发和测试用的出入口、人员、车辆、车位。真实清单等厂家和园区给（docs/01 的 Q07）。
-- 通行记录不放在这里，用模拟器产生：启动后端时设环境变量 PARK_ACCESS_SIMULATOR=true。
-- 改了这个文件，下次启动会重新执行，所以每条都要能重复执行。
INSERT INTO gates (code, name, type) VALUES
  ('P-MAIN','主入口人行闸机','PERSON'),
  ('P-EAST','东侧人行闸机','PERSON'),
  ('P-NORTH','北门人行闸机','PERSON'),
  ('V-IN1','车辆入口 1#道闸','VEHICLE'),
  ('V-OUT2','车辆出口 2#道闸','VEHICLE'),
  ('V-EAST','东侧车行道闸','VEHICLE')
ON CONFLICT DO NOTHING;

INSERT INTO people (person_no, name, department, type)
SELECT 'E' || lpad(i::text, 4, '0'),
  (ARRAY['王','李','张','刘','陈','杨','赵','黄','周','吴','徐','孙','马','朱','胡','郭','何','高','林','罗'])[1 + (i * 7) % 20]
    || (ARRAY['建国','志强','晓燕','海涛','丽娜','文博','雨欣','俊杰','思远','佳宁','明辉','春梅','立新'])[1 + (i * 5) % 13],
  (ARRAY['综合办公室','运维一班','安保中队','物业服务中心','研发一部','研发二部','实验中心','培训部'])[1 + i % 8],
  'EMPLOYEE'
FROM generate_series(1, 200) i
ON CONFLICT DO NOTHING;

INSERT INTO vehicles (plate_no, person_id, type)
SELECT '鲁A' || CASE WHEN i % 4 = 0 THEN 'D' || lpad((i * 379 % 100000)::text, 5, '0')
    ELSE chr(66 + i % 5) || lpad((i * 613 % 10000)::text, 4, '0') END, p.id, 'EMPLOYEE'
FROM generate_series(1, 90) i JOIN people p ON p.person_no = 'E' || lpad(i::text, 4, '0')
ON CONFLICT DO NOTHING;

INSERT INTO parking_spaces (space_no, zone, has_charger, usage_type)
SELECT z.zone || '-' || lpad(i::text, 3, '0'), z.zone, z.zone = 'A' AND i <= 32, z.usage
FROM (VALUES ('A','GENERAL'), ('B','VISITOR'), ('C','LONG_TERM')) z(zone, usage), generate_series(1, 160) i
ON CONFLICT DO NOTHING;
