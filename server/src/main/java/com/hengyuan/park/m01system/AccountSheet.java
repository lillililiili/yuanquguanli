package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.m01system.Entities.User;
import com.hengyuan.park.m01system.Entities.UserMapper;
import com.hengyuan.park.m01system.UserController.SaveRequest;
import jakarta.validation.Validator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Component;

/** 基础资料里的“账号”。停用就是停用账号，不删；写 否 重新启用。 */
@Component
class AccountSheet implements BaseDataSheet {
  private static final Map<String, String> COLUMN = Map.of("username", "账号", "realName", "姓名", "phone", "电话",
      "departmentId", "部门", "roleCode", "角色");

  record DepartmentName(Long id, String name, String parent) {}

  @Mapper
  interface AccountQuery {
    @Select("""
        SELECT u.id::text AS "id", u.username AS "账号", u.real_name AS "姓名", u.phone AS "电话",
          u.department_id::text AS "部门", r.code AS "角色", CASE WHEN u.status = 'DISABLED' THEN '是' END AS "停用"
        FROM users u JOIN roles r ON r.id = u.role_id WHERE u.deleted_at IS NULL ORDER BY u.username""")
    List<Map<String, String>> rows();

    @Select("""
        SELECT d.id, d.name, p.name AS parent FROM departments d LEFT JOIN departments p ON p.id = d.parent_id
        WHERE d.deleted_at IS NULL ORDER BY d.id""")
    List<DepartmentName> departments();

    record RoleName(String code, String name) {}

    @Select("SELECT code, name FROM roles ORDER BY id")
    List<RoleName> roles();
  }

  private final AccountQuery query;
  private final UserMapper accounts;
  private final UserService users;
  private final SessionService passwords;
  private final Validator validator;

  AccountSheet(AccountQuery query, UserMapper accounts, UserService users, SessionService passwords, Validator validator) {
    this.query = query;
    this.accounts = accounts;
    this.users = users;
    this.passwords = passwords;
    this.validator = validator;
  }

  @Override
  public String name() {
    return "账号";
  }

  /** 人员要写平台账号，所以排在人员前面。 */
  @Override
  public int order() {
    return 60;
  }

  @Override
  public List<Column> columns() {
    Map<String, String> roles = new LinkedHashMap<>();
    query.roles().forEach(r -> roles.put(r.code(), r.name()));
    return List.of(Column.text("账号", 40).asKey().hint("字母开头，3 位以上，不分大小写"), Column.text("姓名", 40).required(),
        Column.text("部门", 121).hint("先在“部门”页加好；重名的写成 上级/部门"), Column.choice("角色", roles).required(),
        Column.text("电话", 11).hide().hint("手机号"),
        Column.text("初始密码", 72).whenNew().hint("只在新增时填，10 位以上，有字母和数字，第一次登录必须改"));
  }

  @Override
  public void tidy(Map<String, String> row) {
    // 账号不分大小写，按库里的写法认
    String name = row.get("账号");
    if (name == null) return;
    User u = accounts.byUsername(name);
    if (u != null) row.put("账号", u.username);
  }

  @Override
  public String columnOf(String field) {
    return COLUMN.getOrDefault(field, field);
  }

  /** 部门名称 → 编号。重名的只能写 上级/部门。 */
  private Map<String, Long> departments() {
    Map<String, Long> out = new LinkedHashMap<>();
    List<DepartmentName> all = query.departments();
    for (DepartmentName d : all) {
      boolean only = all.stream().filter(x -> x.name().equals(d.name())).count() == 1;
      if (only || d.parent() == null) out.put(d.name(), d.id());
    }
    for (DepartmentName d : all) if (d.parent() != null) out.putIfAbsent(d.parent() + "/" + d.name(), d.id());
    return out;
  }

  @Override
  public List<Map<String, String>> rows() {
    Map<Long, String> names = new HashMap<>();
    departments().forEach((name, id) -> names.putIfAbsent(id, name));
    List<Map<String, String>> rows = query.rows();
    rows.forEach(r -> r.computeIfPresent("部门", (k, id) -> names.get(Long.valueOf(id))));
    return rows;
  }

  @Override
  public void saveAll(List<Change> changes, Batch batch) {
    Map<String, Long> departments = departments();
    // 算哈希一个要两三百毫秒：检查时不算，导入时几个核一起算
    Map<Change, String> hashes = new ConcurrentHashMap<>();
    changes.parallelStream().filter(c -> c.old() == null).forEach(c -> {
      String p = c.row().get("初始密码");
      hashes.put(c, batch.dryRun() || p == null || p.length() > 72 ? "-" : passwords.hash(p));
    });
    for (Change c : changes) {
      batch.run(List.of(c), () -> {
        Map<String, String> r = c.row();
        String dept = r.get("部门");
        if (dept != null && !departments.containsKey(dept)) {
          throw BizException.field("部门", "没有“" + dept + "”，先在“部门”页加；重名的写成 上级/部门");
        }
        SaveRequest q = new SaveRequest(r.get("账号"), r.get("姓名"), r.getOrDefault("电话", ""),
            dept == null ? null : departments.get(dept), r.get("角色"));
        BaseDataSheet.check(validator, q);
        if (c.old() != null) {
          long id = Long.parseLong(c.old().get("id"));
          users.update(id, q, Auth.user());
          boolean was = "是".equals(c.old().get(STOPPED));
          if (was && !"是".equals(r.get(STOPPED))) users.setStatus(id, UserStatus.ENABLED, Auth.user());
          return;
        }
        String password = r.get("初始密码");
        if (password == null) throw BizException.field("初始密码", "新账号要填初始密码");
        try {
          SessionService.checkStrength(password);
        } catch (BizException e) {
          throw BizException.field("初始密码", "要 10 到 72 位，同时有字母和数字");
        }
        users.create(q, hashes.get(c), Auth.user());
      });
    }
  }

  @Override
  public void stop(Map<String, String> row) {
    users.setStatus(Long.parseLong(row.get("id")), UserStatus.DISABLED, Auth.user());
  }
}
