package com.hengyuan.park;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.m04event.WrongModuleMapper;
import java.io.ByteArrayInputStream;
import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

/** 公共底座和 M01。 */
class ApiTest extends ApiTestBase {
  @Autowired WrongModuleMapper wrong;
  @Autowired UserDirectory userDirectory;
  @Autowired AssetDirectory assets;
  @Autowired DeviceControl devices;
  @Autowired FileService files;

  static Reply create(Client c, Object body, String key) throws Exception {
    return c.call("POST", "/departments", body, "Idempotency-Key", key);
  }

  // ———— 登录 ————

  @Test
  void 没登录什么都看不了() throws Exception {
    Reply r = new Client().call("GET", "/departments", null);
    assertThat(r.http()).isEqualTo(401);
    assertThat(r.code()).isEqualTo(40101);
    assertThat(r.json().get("traceId").asString()).hasSize(16);
  }

  @Test
  void 任意账号密码进不去_错五次锁定() throws Exception {
    Client c = new Client();
    assertThat(c.call("POST", "/auth/login", Map.of("username", "随便", "password", "123")).code()).isEqualTo(40102);
    for (int i = 0; i < 4; i++) {
      assertThat(c.call("POST", "/auth/login", Map.of("username", "viewer", "password", "x")).code()).isEqualTo(40102);
    }
    Reply locked = c.call("POST", "/auth/login", Map.of("username", "viewer", "password", "x"));
    assertThat(locked.code()).isEqualTo(40103);
    assertThat(locked.data().get("lockedUntil").asString()).endsWith("+08:00");
    assertThat(c.call("POST", "/auth/login", Map.of("username", "viewer", "password", PASSWORD)).code()).isEqualTo(40103);
    db.update("UPDATE users SET locked_until = now() - interval '1 second' WHERE username = 'viewer'");
    new Client().login("viewer", PASSWORD);
  }

  @Test
  void 初始密码必须先改_改完别处的登录失效() throws Exception {
    db.update("UPDATE users SET must_change_password = true WHERE username = 'boss'");
    Client a = boss();
    Client b = boss();
    assertThat(a.call("GET", "/departments", null).code()).isEqualTo(40302);
    assertThat(a.call("PUT", "/auth/password", Map.of("oldPassword", "不对", "newPassword", "New-pass-2026"))
        .data().at("/fieldErrors/oldPassword").asString()).isEqualTo("原密码不对");
    assertThat(a.call("PUT", "/auth/password", Map.of("oldPassword", PASSWORD, "newPassword", "short1")).code()).isEqualTo(40001);
    assertThat(a.call("PUT", "/auth/password", Map.of("oldPassword", PASSWORD, "newPassword", "New-pass-2026")).code()).isZero();
    assertThat(a.call("GET", "/departments", null).code()).isZero();
    assertThat(b.call("GET", "/departments", null).code()).isEqualTo(40101);
  }

  @Test
  void 空库启动时建好了管理员() throws Exception {
    Client c = new Client().login("admin", "First-admin-2026");
    JsonNode me = c.call("GET", "/auth/me", null).data();
    assertThat(me.at("/user/roleName").asString()).isEqualTo("超级管理员");
    assertThat(me.at("/user/mustChangePassword").asBoolean()).isTrue();
    assertThat(me.get("permissions").size()).isEqualTo(13);
  }

  @Test
  void 退出_停用_过期_都马上失效() throws Exception {
    Client a = boss();
    assertThat(a.call("POST", "/auth/logout", null).code()).isZero();
    assertThat(a.call("GET", "/auth/me", null).code()).isEqualTo(40101);

    Client b = boss();
    db.update("UPDATE users SET status = 'DISABLED' WHERE username = 'boss'");
    assertThat(b.call("GET", "/auth/me", null).code()).isEqualTo(40101);
    assertThat(b.call("POST", "/auth/login", Map.of("username", "boss", "password", PASSWORD)).message()).contains("已停用");
    db.update("UPDATE users SET status = 'ENABLED' WHERE username = 'boss'");
    assertThat(b.call("GET", "/auth/me", null).code()).isZero();
    db.update("UPDATE user_sessions SET expires_at = now()");
    assertThat(b.call("GET", "/auth/me", null).code()).isEqualTo(40101);
  }

  // ———— 权限 ————

  @Test
  void 没权限的看不了_改了权限马上生效() throws Exception {
    Client v = new Client().login("viewer", PASSWORD);
    assertThat(v.call("GET", "/departments", null).code()).isEqualTo(40301);
    assertThat(v.call("GET", "/departments/export", null).code()).isEqualTo(40301);
    assertThat(create(v, Map.of("name", "偷建的"), key()).code()).isEqualTo(40301);
    assertThat(v.call("GET", "/departments/options", null).code()).isZero();
    db.update("UPDATE users SET role_id = (SELECT id FROM roles WHERE code = 'SUPER_ADMIN') WHERE username = 'viewer'");
    assertThat(v.call("GET", "/departments", null).code()).isZero();
  }

  @Test
  void 别的网站替用户提交会被拦() throws Exception {
    Client c = boss();
    c.csrf = null;
    assertThat(create(c, Map.of("name", "x"), key()).code()).isEqualTo(40301);
    assertThat(db.queryForObject("SELECT count(*) FROM departments", Integer.class)).isZero();
  }

  // ———— 列表、新增、修改、删除 ————

  @Test
  void 新增后能查到_改名_删除后同名可以再建() throws Exception {
    Client c = boss();
    JsonNode top = create(c, Map.of("name", " 运维中心 ", "sortNo", 1), key()).data();
    assertThat(top.get("name").asString()).isEqualTo("运维中心");
    assertThat(top.get("id").isString()).isTrue();
    String id = top.get("id").asString();

    Reply dup = create(c, Map.of("name", "运维中心"), key());
    assertThat(dup.code()).isEqualTo(40903);
    assertThat(dup.data().at("/fieldErrors/name").asString()).contains("同名");
    assertThat(create(c, Map.of("name", " "), key()).data().at("/fieldErrors/name").asString()).isEqualTo("请输入部门名称");

    JsonNode child = create(c, Map.of("name", "一班", "parentId", id), key()).data();
    assertThat(child.get("parentName").asString()).isEqualTo("运维中心");
    assertThat(c.call("PUT", "/departments/" + id, Map.of("name", "运维中心", "parentId", child.get("id").asString()))
        .message()).contains("不能放到自己或下级");
    assertThat(c.call("DELETE", "/departments/" + id, null).message()).contains("还有下级部门");

    // 改成没有上级
    assertThat(c.call("PUT", "/departments/" + child.get("id").asString(), Map.of("name", "一班")).code()).isZero();
    assertThat(c.call("GET", "/departments?keyword=" + enc("一班"), null).data().at("/items/0/parentId").isNull()).isTrue();

    assertThat(c.call("DELETE", "/departments/" + id, null).code()).isZero();
    assertThat(c.call("DELETE", "/departments/" + id, null).code()).isEqualTo(40401);
    assertThat(create(c, Map.of("name", "运维中心"), key()).code()).isZero();
  }

  @Test
  void 部门有人不能删() throws Exception {
    Client c = boss();
    String id = create(c, Map.of("name", "有人的"), key()).data().get("id").asString();
    db.update("UPDATE users SET department_id = ? WHERE username = 'guard'", Long.valueOf(id));
    assertThat(c.call("DELETE", "/departments/" + id, null).message()).contains("还有人");
    assertThat(c.call("GET", "/departments", null).data().at("/items/0/userCount").asInt()).isEqualTo(1);
  }

  @Test
  void 翻页不重不漏_导出行数等于总数() throws Exception {
    db.update("INSERT INTO departments (name) SELECT '部门' || lpad(g::text, 3, '0') FROM generate_series(1, 125) g");
    Client c = boss();
    java.util.Set<String> ids = new java.util.HashSet<>();
    for (int p = 1; p <= 13; p++) {
      JsonNode d = c.call("GET", "/departments?pageSize=10&page=" + p, null).data();
      assertThat(d.get("total").asInt()).isEqualTo(125);
      d.get("items").forEach(i -> ids.add(i.get("id").asString()));
    }
    assertThat(ids).hasSize(125);
    assertThat(c.call("GET", "/departments?pageSize=101", null).code()).isEqualTo(40001);
    assertThat(c.call("GET", "/departments?page=abc", null).code()).isEqualTo(40001);
    assertThat(c.call("GET", "/departments?sort=" + enc("name;drop table users"), null).code()).isEqualTo(40001);
    assertThat(c.call("GET", "/departments?keyword=" + enc("%"), null).data().get("total").asInt()).isZero();
    assertThat(c.call("GET", "/departments?sort=-name", null).data().at("/items/0/name").asString()).isEqualTo("部门125");

    HttpResponse<byte[]> x = c.raw("GET", "/departments/export?keyword=" + enc("部门"), null);
    assertThat(x.headers().firstValue("Content-Disposition").orElseThrow()).contains(".xlsx");
    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(x.body()))) {
      List<Row> rows = book.getFirstSheet().read();
      assertThat(rows).hasSize(126);
      assertThat(rows.getFirst().getCellText(0)).isEqualTo("部门名称");
      assertThat(rows.get(1).getCellText(4)).matches("\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d");
      assertThat(rows.get(1).getOptionalCell(1).map(cell -> cell.getValue()).orElse(null)).isNull();
    }
  }

  // ———— 防重复提交 ————

  @Test
  void 同一个编号提交十次只建一条() throws Exception {
    Client c = boss();
    String key = key();
    List<CompletableFuture<Reply>> all = java.util.stream.IntStream.range(0, 10).mapToObj(i -> CompletableFuture.supplyAsync(() -> {
      try {
        return create(c, Map.of("name", "连点"), key);
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    })).toList();
    for (CompletableFuture<Reply> f : all) assertThat(f.join().code()).isIn(0, 40904);
    assertThat(db.queryForObject("SELECT count(*) FROM departments", Integer.class)).isEqualTo(1);

    Reply again = create(c, Map.of("name", "连点"), key);
    assertThat(again.data().get("id").asString()).isEqualTo(
        db.queryForObject("SELECT id::text FROM departments", String.class));
    assertThat(create(c, Map.of("name", "换了内容"), key).message()).contains("内容改过了");
    assertThat(c.call("POST", "/departments", Map.of("name", "没带编号")).code()).isEqualTo(40001);
  }

  // ———— 操作日志、越界写表 ————

  @Test
  void 成功和失败的操作都有日志_不含密码() throws Exception {
    Client c = boss();
    create(c, Map.of("name", "记一笔"), key());
    create(new Client().login("viewer", PASSWORD), Map.of("name", "没权限"), key());
    new Client().call("POST", "/auth/login", Map.of("username", "boss", "password", "错的密码"));
    List<Map<String, Object>> logs = db.queryForList("SELECT * FROM operation_logs ORDER BY id");
    assertThat(logs).extracting(l -> l.get("action") + ":" + l.get("succeeded"))
        .containsExactly("登录:true", "新增部门:true", "登录:true", "新增部门:false", "登录:false");
    assertThat(logs.get(1)).containsEntry("target_no", "记一笔").containsEntry("real_name_snapshot", "测试boss")
        .containsEntry("role_name_snapshot", "超级管理员");
    assertThat(logs.get(1).get("client_ip").toString()).contains("127.0.0.1");
    assertThat(logs.toString()).doesNotContain("错的密码");
  }

  @Test
  void 模块写别人的表当场报错() {
    assertThatThrownBy(() -> wrong.writeDepartments()).rootCause().hasMessageContaining("M04 不能写表 departments，它归 M01");
    assertThat(db.queryForObject("SELECT count(*) FROM departments", Integer.class)).isZero();
  }

  // ———— 附件 ————

  @Test
  void 附件传上去能原样取回_别人看不到_假图片传不了() throws Exception {
    Client c = boss();
    Reply up = upload(c, "event", "现场.png", PNG);
    assertThat(up.code()).as(up.toString()).isZero();
    String path = up.data().get("url").asString().replace("/api/v1", "");
    HttpResponse<byte[]> down = c.raw("GET", path, null);
    assertThat(down.body()).isEqualTo(PNG);
    assertThat(down.headers().firstValue("Content-Type")).contains("image/png");
    assertThat(new Client().login("guard", PASSWORD).call("GET", path, null).code()).isEqualTo(40401);
    assertThat(upload(c, "event", "网页.png", "<script>alert(1)</script>".getBytes()).code()).isEqualTo(40001);
  }

  @Test
  void 附件挂到单据后能列出来_能读内容() throws Exception {
    Client c = boss();
    long id = Long.parseLong(upload(c, "event", "现场.png", PNG).data().get("id").asString());
    assertThatThrownBy(() -> files.open(id)).hasMessage("没找到这条记录"); // 还没挂上
    long boss = db.queryForObject("SELECT id FROM users WHERE username = 'boss'", Long.class);
    db.update("UPDATE files SET biz_id = 990001 WHERE id = ? AND uploaded_by = ?", id, boss);
    assertThat(files.of("event", 990001)).singleElement().satisfies(f -> assertThat(f.fileName()).isEqualTo("现场.png"));
    assertThat(files.of("work_order", 990001)).isEmpty();
    try (var in = files.open(id)) {
      assertThat(in.readAllBytes()).isEqualTo(PNG);
    }
  }

  @Test
  void 系统存的附件_挂上前谁都看不到_挂过的不改() throws Exception {
    long id = files.save("event", null, "抓拍.png", PNG, null, null);
    assertThat(boss().call("GET", "/files/" + id, null).code()).isEqualTo(40401);
    files.attach(id, "work_order", 990002); // 类型不对，不挂
    files.attach(id, "event", 990002);
    files.attach(id, "event", 990003);
    assertThat(files.of("event", 990002)).singleElement().satisfies(f -> assertThat(f.id()).isEqualTo(id));
    assertThat(files.of("event", 990003)).isEmpty();
    long direct = files.save("camera_snapshot", 990004L, "抓拍.png", PNG, null, null);
    assertThat(files.of("camera_snapshot", 990004)).singleElement().satisfies(f -> assertThat(f.id()).isEqualTo(direct));
  }

  // ———— 推送 ————


  @Test
  void 推送按权限和数据范围发_退出后断开() throws Exception {
    Client a = boss();
    Client g = new Client().login("guard", PASSWORD);
    Socket boss = new Socket();
    Socket guard = new Socket();
    boss.open(a, "[\"event\",\"power\"]");
    guard.open(g, "[\"event\",\"power\"]");
    assertThat(boss.next()).contains("event").contains("power");
    assertThat(guard.next()).contains("event").doesNotContain("power");

    push.publish("event", "updated", "7", Map.of("title", "别人的"), u -> u.canSeeOwnedBy(-1L));
    push.publish("power", "updated", null, Map.of("loadKw", 1), u -> true);
    assertThat(boss.next()).contains("别人的").contains("\"id\":\"7\"");
    assertThat(boss.next()).contains("loadKw");
    assertThat(guard.got.poll(500, TimeUnit.MILLISECONDS)).isNull();

    a.call("POST", "/auth/logout", null);
    assertThat(boss.closed.get(3, TimeUnit.SECONDS)).isEqualTo(4401);
    assertThat(guard.closed).isNotDone();
  }

  @Test
  void 没登录连不上推送() {
    assertThatThrownBy(() -> new Socket().open(new Client(), "[]")).hasStackTraceContaining("401");
  }

  static String enc(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8);
  }

  @Test
  void 模块之间查人查设备() {
    assertThat(userDirectory.withPermission("security:view")).extracting(UserDirectory.UserBrief::realName).contains("测试guard", "测试boss");
    assertThat(userDirectory.withPermission("system:manage")).extracting(UserDirectory.UserBrief::realName).doesNotContain("测试guard");
    assertThat(userDirectory.find(-1)).isNull();

    long b = db.queryForObject("INSERT INTO buildings (code, name, floor_count) VALUES ('T9','测试楼',1) RETURNING id", Long.class);
    long f = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?, 1, '1F') RETURNING id", Long.class, b);
    long d = db.queryForObject("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id) "
        + "SELECT 'T9-ENV-001', '温度计', 'ENV', id, ?, ? FROM subsystems WHERE code = 'BA' RETURNING id", Long.class, b, f);
    assertThat(assets.device(d).place().floorName()).isEqualTo("1F");
    assertThat(assets.device(d).place().roomName()).isNull();
    assertThat(assets.place(b, null, null).buildingName()).isEqualTo("测试楼");
    assertThat(assets.place(b, f, 999L)).isNull();
    db.update("DELETE FROM devices WHERE id = ?", d);
    db.update("DELETE FROM floors WHERE id = ?", f);
    db.update("DELETE FROM buildings WHERE id = ?", b);
  }

  @Test
  void 没做好的模块有东西顶着_不会启动失败() {
    assertThatThrownBy(() -> devices.send(new DeviceControl.Command(1, "ON", null, "测试", null, null, "k")))
        .hasMessage("设备控制还没接好");
  }
}
