-- 开发和测试用的账号，每个角色至少一个，密码都是 Park-dev-2026。正式环境不会执行这个目录。
-- 改了这个文件，下次启动会重新执行，所以每条都要能重复执行。
INSERT INTO departments (name, sort_no) VALUES
  ('物业服务中心', 1),
  ('运维一班', 2),
  ('安保中队', 3),
  ('综合办公室', 4),
  ('消防控制室', 5)
ON CONFLICT DO NOTHING;

INSERT INTO users (username, real_name, password_hash, department_id, role_id, must_change_password)
SELECT v.username, v.real_name, '$2b$10$UeP8m676bMLPajvQw2kareIkDzgH9BGuB7xLbGOcKdWwvB2t9J3wO', d.id, r.id, false
FROM (VALUES
  ('dispatcher','赵敏','物业服务中心','DISPATCHER'),
  ('maintainer','张伟','运维一班','MAINTAINER'),
  ('maintainer2','李强','运维一班','MAINTAINER'),
  ('guard','王磊','安保中队','SECURITY_GUARD'),
  ('leader','孟刚','综合办公室','PARK_LEADER'),
  ('approver','刘洋','综合办公室','VISITOR_APPROVER'),
  ('viewer','陈刚','消防控制室','VIEWER')
) v(username, real_name, dept, role)
JOIN roles r ON r.code = v.role
LEFT JOIN departments d ON d.name = v.dept AND d.parent_id IS NULL AND d.deleted_at IS NULL
ON CONFLICT DO NOTHING;
