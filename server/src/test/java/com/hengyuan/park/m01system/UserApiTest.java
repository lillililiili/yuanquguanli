package com.hengyuan.park.m01system;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import java.io.ByteArrayInputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class UserApiTest extends ApiTestBase {
  private static Map<String, Object> form(String username, String realName, String role) {
    return new HashMap<>(Map.of("username", username, "realName", realName, "roleCode", role));
  }

  private String id(String username) {
    return db.queryForObject("SELECT id::text FROM users WHERE username = ? AND deleted_at IS NULL", String.class, username);
  }

  private Client login(String username, String password) throws Exception {
    return new Client() {}.login(username, password);
  }

  private static String enc(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8);
  }

  /** 让 viewer 也能管系统，但不是超级管理员。 */
  @BeforeEach
  void helper() {
    db.update("INSERT INTO role_permissions (role_id, permission_code) SELECT id, 'system:manage' FROM roles WHERE code = 'VIEWER'");
  }

  @AfterEach
  void undo() {
    db.update("DELETE FROM role_permissions WHERE permission_code = 'system:manage' "
        + "AND role_id = (SELECT id FROM roles WHERE code = 'VIEWER')");
    db.update("UPDATE users SET status = 'ENABLED' WHERE username = 'admin'");
  }

  @Test
  void 新增后用初始密码登录_必须改密码_密码不进日志和缓存() throws Exception {
    Client c = boss();
    long dept = db.queryForObject("INSERT INTO departments (name) VALUES ('运维一班') RETURNING id", Long.class);
    Map<String, Object> body = form("zhangsan", " 张三 ", "MAINTAINER");
    body.put("phone", "13900000001");
    body.put("departmentId", String.valueOf(dept));
    Reply r = c.call("POST", "/users", body);
    assertThat(r.code()).as(r.toString()).isZero();
    JsonNode u = r.data().get("user");
    assertThat(u.get("realName").asString()).isEqualTo("张三");
    assertThat(u.get("phoneMasked").asString()).isEqualTo("139****0001");
    assertThat(u.get("departmentName").asString()).isEqualTo("运维一班");
    assertThat(u.get("statusText").asString()).isEqualTo("启用");
    assertThat(u.get("lastLoginAt").isNull()).isTrue();
    assertThat(r.json().toString()).doesNotContain("13900000001");

    String password = r.data().get("initialPassword").asString();
    assertThat(password).hasSize(12);
    Client z = login("zhangsan", password);
    assertThat(z.call("GET", "/users/options", null).code()).isEqualTo(40302);
    assertThat(z.call("PUT", "/auth/password", Map.of("oldPassword", password, "newPassword", "Changed-2026")).code()).isZero();
    assertThat(z.call("GET", "/users/options", null).code()).isZero();
    assertThat(db.queryForList("SELECT * FROM operation_logs").toString()).doesNotContain(password).doesNotContain("13900000001");

    assertThat(c.call("POST", "/users", form("ZhangSan", "另一个", "VIEWER")).data().at("/fieldErrors/username").asString())
        .isEqualTo("账号已存在");
  }

  @Test
  void 填错的指出是哪一项() throws Exception {
    Client c = boss();
    JsonNode e = c.call("POST", "/users", Map.of("username", "1x", "realName", " ", "phone", "123")).data().get("fieldErrors");
    assertThat(e.propertyNames()).containsExactlyInAnyOrder("username", "realName", "phone", "roleCode");
    assertThat(c.call("POST", "/users", form("lisi", "李四", "NOBODY")).data().at("/fieldErrors/roleCode").asString()).isEqualTo("角色不存在");
    Map<String, Object> body = form("lisi", "李四", "VIEWER");
    body.put("departmentId", 999999);
    assertThat(c.call("POST", "/users", body).data().at("/fieldErrors/departmentId").asString()).contains("部门不存在");
  }

  @Test
  void 修改_不传手机号就不动_传空就清掉() throws Exception {
    Client c = boss();
    db.update("UPDATE users SET phone = '13900000002' WHERE username = 'guard'");
    Map<String, Object> body = form("guard", "王五", "SECURITY_GUARD");
    assertThat(c.call("PUT", "/users/" + id("guard"), body).data().get("phoneMasked").asString()).isEqualTo("139****0002");
    body.put("phone", "");
    assertThat(c.call("PUT", "/users/" + id("guard"), body).data().get("phoneMasked").isNull()).isTrue();
    assertThat(c.call("PUT", "/users/" + id("guard"), form("guard2", "王五", "SECURITY_GUARD")).data()
        .at("/fieldErrors/username").asString()).contains("不能改");
    assertThat(c.call("PUT", "/users/999999", form("nobody", "无", "VIEWER")).code()).isEqualTo(40401);
    assertThat(db.queryForList("SELECT detail FROM operation_logs WHERE action = '修改用户' ORDER BY id", String.class).getFirst())
        .isEqualTo("姓名：测试guard → 王五");
  }

  @Test
  void 换角色马上生效_推送断开但不用重新登录() throws Exception {
    Client c = boss();
    Client g = login("guard", PASSWORD);
    Socket s = new Socket() {};
    s.open(g, "[\"event\"]");
    s.next();
    assertThat(c.call("PUT", "/users/" + id("guard"), form("guard", "测试guard", "PARK_LEADER")).data().get("roleName").asString())
        .isEqualTo("园区领导");
    assertThat(s.closed.get(3, TimeUnit.SECONDS)).isEqualTo(4401);
    assertThat(g.call("GET", "/auth/me", null).data().at("/user/roleCode").asString()).isEqualTo("PARK_LEADER");
  }

  @Test
  void 停用后立刻下线_启用后要重新登录() throws Exception {
    Client c = boss();
    Client g = login("guard", PASSWORD);
    String path = "/users/" + id("guard") + "/status";
    assertThat(c.call("PUT", path, Map.of("status", "DISABLED")).data().get("statusText").asString()).isEqualTo("停用");
    assertThat(g.call("GET", "/auth/me", null).code()).isEqualTo(40101);
    assertThat(c.call("GET", "/users/options?keyword=guard", null).data().size()).isZero();
    assertThat(c.call("PUT", path, Map.of("status", "ENABLED")).code()).isZero();
    assertThat(g.call("GET", "/auth/me", null).code()).isEqualTo(40101);
    login("guard", PASSWORD);
    assertThat(c.call("PUT", path, Map.of("status", "GONE")).code()).isEqualTo(40001);
  }

  @Test
  void 重置密码_旧密码失效_锁定解除() throws Exception {
    Client c = boss();
    Client g = login("guard", PASSWORD);
    db.update("UPDATE users SET locked_until = now() + interval '10 minutes' WHERE username = 'guard'");
    String password = c.call("POST", "/users/" + id("guard") + "/reset-password", null).data().get("initialPassword").asString();
    assertThat(g.call("GET", "/auth/me", null).code()).isEqualTo(40101);
    assertThat(g.call("POST", "/auth/login", Map.of("username", "guard", "password", PASSWORD)).code()).isEqualTo(40102);
    assertThat(login("guard", password).call("GET", "/auth/me", null).data().at("/user/mustChangePassword").asBoolean()).isTrue();
  }

  @Test
  void 锁定的账号列表里看得出来_能解锁() throws Exception {
    Client c = boss();
    db.update("UPDATE users SET locked_until = now() + interval '10 minutes' WHERE username = 'guard'");
    assertThat(c.call("GET", "/users?keyword=guard", null).data().at("/items/0/lockedUntil").isNull()).isFalse();
    assertThat(new Client().call("POST", "/auth/login", Map.of("username", "guard", "password", PASSWORD)).code()).isEqualTo(40103);
    Reply r = c.call("POST", "/users/" + id("guard") + "/unlock", null);
    assertThat(r.data().get("lockedUntil").isNull()).isTrue();
    login("guard", PASSWORD); // 密码没变
    db.update("UPDATE users SET locked_until = now() - interval '1 minute' WHERE username = 'guard'");
    assertThat(c.call("GET", "/users?keyword=guard", null).data().at("/items/0/lockedUntil").isNull()).isTrue();
    assertThat(login("guard", PASSWORD).call("POST", "/users/" + id("guard") + "/unlock", null).code()).isEqualTo(40301);
  }

  @Test
  void 不能把自己锁在外面() throws Exception {
    Client c = boss();
    String me = id("boss");
    assertThat(c.call("PUT", "/users/" + me + "/status", Map.of("status", "DISABLED")).message()).contains("不能停用自己");
    assertThat(c.call("PUT", "/users/" + me, form("boss", "测试boss", "VIEWER")).data().at("/fieldErrors/roleCode").asString())
        .contains("不能改自己的角色");
    assertThat(c.call("POST", "/users/" + me + "/reset-password", null).code()).isEqualTo(40902);
  }

  @Test
  void 两个超级管理员同时互相停用_至少留一个() throws Exception {
    db.update("UPDATE users SET status = 'DISABLED' WHERE username = 'admin'");
    addUser("boss2", "SUPER_ADMIN");
    Client a = boss();
    Client b = login("boss2", PASSWORD);
    String ia = id("boss");
    String ib = id("boss2");
    CompletableFuture<Void> one = CompletableFuture.runAsync(() -> disable(a, ib));
    CompletableFuture<Void> two = CompletableFuture.runAsync(() -> disable(b, ia));
    CompletableFuture.allOf(one, two).join();
    assertThat(db.queryForObject("SELECT count(*) FROM users u JOIN roles r ON r.id = u.role_id "
        + "WHERE r.code = 'SUPER_ADMIN' AND u.status = 'ENABLED'", Integer.class)).isEqualTo(1);
  }

  private static void disable(Client c, String id) {
    try {
      assertThat(c.call("PUT", "/users/" + id + "/status", Map.of("status", "DISABLED")).code()).isIn(0, 40902, 40101);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  @Test
  void 普通管理员动不了超级管理员() throws Exception {
    Client v = login("viewer", PASSWORD);
    assertThat(v.call("GET", "/users", null).code()).isZero();
    assertThat(v.call("POST", "/users", form("sneaky", "偷偷", "SUPER_ADMIN")).code()).isEqualTo(40301);
    assertThat(v.call("PUT", "/users/" + id("guard"), form("guard", "x", "SUPER_ADMIN")).code()).isEqualTo(40301);
    assertThat(v.call("PUT", "/users/" + id("boss"), form("boss", "x", "VIEWER")).code()).isEqualTo(40301);
    assertThat(v.call("PUT", "/users/" + id("boss") + "/status", Map.of("status", "DISABLED")).code()).isEqualTo(40301);
    assertThat(v.call("POST", "/users/" + id("boss") + "/reset-password", null).code()).isEqualTo(40301);
    assertThat(v.call("GET", "/users/export", null).code()).isEqualTo(40301); // 没有导出权限
  }

  @Test
  void 没权限的只能用选人下拉框() throws Exception {
    Client g = login("guard", PASSWORD);
    assertThat(g.call("GET", "/users", null).code()).isEqualTo(40301);
    assertThat(g.call("POST", "/users", form("x123", "x", "VIEWER")).code()).isEqualTo(40301);
    assertThat(g.call("POST", "/users/" + id("viewer") + "/reset-password", null).code()).isEqualTo(40301);
    JsonNode list = g.call("GET", "/users/options?permission=security:view&keyword=guard", null).data();
    assertThat(list.size()).isEqualTo(1);
    assertThat(list.get(0).propertyNames()).containsExactlyInAnyOrder("id", "realName", "departmentName");
  }

  @Test
  void 按条件查_导出行数等于总数() throws Exception {
    long dept = db.queryForObject("INSERT INTO departments (name) VALUES ('巡检队') RETURNING id", Long.class);
    db.update("INSERT INTO users (username, password_hash, real_name, role_id, department_id, status) SELECT 'u' || g, 'x', "
        + "'队员' || g, (SELECT id FROM roles WHERE code = 'MAINTAINER'), ?, CASE WHEN g % 5 = 0 THEN 'DISABLED' ELSE 'ENABLED' END "
        + "FROM generate_series(1, 120) g", dept);
    Client c = boss();
    assertThat(total(c, "keyword=" + enc("巡检"))).isEqualTo(120);
    assertThat(total(c, "departmentId=" + dept + "&status=DISABLED")).isEqualTo(24);
    assertThat(total(c, "roleCode=SECURITY_GUARD")).isEqualTo(1);
    assertThat(total(c, "keyword=U12&roleCode=MAINTAINER")).isEqualTo(2);
    assertThat(c.call("GET", "/users?status=XX", null).code()).isEqualTo(40001);
    var x = c.raw("GET", "/users/export?status=ENABLED&departmentId=" + dept, null);
    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(x.body()))) {
      List<Row> rows = book.getFirstSheet().read();
      assertThat(rows).hasSize(97);
      assertThat(rows.get(1).getCellText(6)).isEqualTo("启用");
    }
  }

  private static int total(Client c, String q) throws Exception {
    return c.call("GET", "/users?pageSize=10&" + q, null).data().get("total").asInt();
  }
}
