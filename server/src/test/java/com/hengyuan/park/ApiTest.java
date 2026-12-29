package com.hengyuan.park;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m04event.WrongModuleMapper;
import java.io.ByteArrayInputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.lifecycle.Startables;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 起真的数据库、Redis、对象存储，从 HTTP 口子进去测。 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApiTest {
  static final PostgreSQLContainer PG = new PostgreSQLContainer("postgres:17");
  static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8-alpine").withExposedPorts(6379);
  static final GenericContainer<?> S3 = new GenericContainer<>("chrislusf/seaweedfs:4.59").withExposedPorts(9000)
      .withCopyFileToContainer(MountableFile.forHostPath("../deploy/s3.json"), "/etc/seaweedfs/s3.json")
      .withCommand("server -dir=/data -s3 -s3.port=9000 -s3.config=/etc/seaweedfs/s3.json -ip.bind=0.0.0.0")
      .waitingFor(Wait.forListeningPort());

  static {
    Startables.deepStart(PG, REDIS, S3).join();
  }

  @DynamicPropertySource
  static void props(DynamicPropertyRegistry r) {
    r.add("spring.datasource.url", PG::getJdbcUrl);
    r.add("spring.datasource.username", PG::getUsername);
    r.add("spring.datasource.password", PG::getPassword);
    r.add("spring.data.redis.url", () -> "redis://" + REDIS.getHost() + ":" + REDIS.getMappedPort(6379));
    r.add("park.storage.endpoint", () -> "http://" + S3.getHost() + ":" + S3.getMappedPort(9000));
    r.add("park.storage.access-key", () -> "park_local");
    r.add("park.storage.secret-key", () -> "park_local_secret");
    r.add("park.admin-password", () -> "First-admin-2026");
    r.add("park.cookie-secure", () -> "false");
  }

  static final String PASSWORD = "Test-pass-2026";
  static final String HASH = new BCryptPasswordEncoder(4).encode(PASSWORD);
  static final JsonMapper JSON = JsonMapper.builder().build();
  static final HttpClient HTTP = HttpClient.newHttpClient();

  @LocalServerPort int port;
  @Autowired JdbcTemplate db;
  @Autowired PushHub push;
  @Autowired WrongModuleMapper wrong;

  /** 一个登录着的人。 */
  class Client {
    String cookie;
    String csrf;

    HttpResponse<byte[]> raw(String method, String path, Object body, String... headers) throws Exception {
      HttpRequest.Builder b = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1" + path));
      if (cookie != null) b.header("Cookie", cookie);
      if (csrf != null) b.header("X-CSRF-Token", csrf);
      for (int i = 0; i < headers.length; i += 2) b.header(headers[i], headers[i + 1]);
      if (body instanceof byte[] bytes) b.method(method, HttpRequest.BodyPublishers.ofByteArray(bytes));
      else if (body != null) {
        b.header("Content-Type", "application/json").method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
      } else b.method(method, HttpRequest.BodyPublishers.noBody());
      return HTTP.send(b.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    Reply call(String method, String path, Object body, String... headers) throws Exception {
      HttpResponse<byte[]> r = raw(method, path, body, headers);
      return new Reply(r.statusCode(), JSON.readTree(r.body()), r);
    }

    Reply create(Object body, String key) throws Exception {
      return call("POST", "/departments", body, "Idempotency-Key", key);
    }

    Client login(String username, String password) throws Exception {
      Reply r = call("POST", "/auth/login", Map.of("username", username, "password", password));
      assertThat(r.code()).as(r.toString()).isZero();
      String set = r.raw().headers().firstValue("Set-Cookie").orElseThrow();
      assertThat(set).contains("HttpOnly").contains("SameSite=Lax");
      cookie = set.split(";")[0];
      csrf = r.data().get("csrfToken").asString();
      return this;
    }
  }

  record Reply(int http, JsonNode json, HttpResponse<byte[]> raw) {
    int code() {
      return json.get("code").asInt();
    }

    String message() {
      return json.get("message").asString();
    }

    JsonNode data() {
      return json.get("data");
    }

    @Override
    public String toString() {
      return http + " " + json;
    }
  }

  @BeforeEach
  void users() {
    // 只清测试自己建的
    db.update("DELETE FROM operation_logs");
    db.update("DELETE FROM user_sessions");
    db.update("DELETE FROM users WHERE username <> 'admin'");
    db.update("DELETE FROM departments");
    addUser("boss", "SUPER_ADMIN");
    addUser("viewer", "VIEWER");
    addUser("guard", "SECURITY_GUARD");
  }

  void addUser(String name, String role) {
    db.update("INSERT INTO users (username, password_hash, real_name, role_id, must_change_password) "
        + "SELECT ?, ?, ?, id, false FROM roles WHERE code = ?", name, HASH, "测试" + name, role);
  }

  Client boss() throws Exception {
    return new Client().login("boss", PASSWORD);
  }

  static String key() {
    return UUID.randomUUID().toString();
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
    assertThat(v.create(Map.of("name", "偷建的"), key()).code()).isEqualTo(40301);
    assertThat(v.call("GET", "/departments/options", null).code()).isZero();
    db.update("UPDATE users SET role_id = (SELECT id FROM roles WHERE code = 'SUPER_ADMIN') WHERE username = 'viewer'");
    assertThat(v.call("GET", "/departments", null).code()).isZero();
  }

  @Test
  void 别的网站替用户提交会被拦() throws Exception {
    Client c = boss();
    c.csrf = null;
    assertThat(c.create(Map.of("name", "x"), key()).code()).isEqualTo(40301);
    assertThat(db.queryForObject("SELECT count(*) FROM departments", Integer.class)).isZero();
  }

  // ———— 列表、新增、修改、删除 ————

  @Test
  void 新增后能查到_改名_删除后同名可以再建() throws Exception {
    Client c = boss();
    JsonNode top = c.create(Map.of("name", " 运维中心 ", "sortNo", 1), key()).data();
    assertThat(top.get("name").asString()).isEqualTo("运维中心");
    assertThat(top.get("id").isString()).isTrue();
    String id = top.get("id").asString();

    Reply dup = c.create(Map.of("name", "运维中心"), key());
    assertThat(dup.code()).isEqualTo(40903);
    assertThat(dup.data().at("/fieldErrors/name").asString()).contains("同名");
    assertThat(c.create(Map.of("name", " "), key()).data().at("/fieldErrors/name").asString()).isEqualTo("请输入部门名称");

    JsonNode child = c.create(Map.of("name", "一班", "parentId", id), key()).data();
    assertThat(child.get("parentName").asString()).isEqualTo("运维中心");
    assertThat(c.call("PUT", "/departments/" + id, Map.of("name", "运维中心", "parentId", child.get("id").asString()))
        .message()).contains("不能放到自己或下级");
    assertThat(c.call("DELETE", "/departments/" + id, null).message()).contains("还有下级部门");

    // 改成没有上级
    assertThat(c.call("PUT", "/departments/" + child.get("id").asString(), Map.of("name", "一班")).code()).isZero();
    assertThat(c.call("GET", "/departments?keyword=" + enc("一班"), null).data().at("/items/0/parentId").isNull()).isTrue();

    assertThat(c.call("DELETE", "/departments/" + id, null).code()).isZero();
    assertThat(c.call("DELETE", "/departments/" + id, null).code()).isEqualTo(40401);
    assertThat(c.create(Map.of("name", "运维中心"), key()).code()).isZero();
  }

  @Test
  void 部门有人不能删() throws Exception {
    Client c = boss();
    String id = c.create(Map.of("name", "有人的"), key()).data().get("id").asString();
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
        return c.create(Map.of("name", "连点"), key);
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    })).toList();
    for (CompletableFuture<Reply> f : all) assertThat(f.join().code()).isIn(0, 40904);
    assertThat(db.queryForObject("SELECT count(*) FROM departments", Integer.class)).isEqualTo(1);

    Reply again = c.create(Map.of("name", "连点"), key);
    assertThat(again.data().get("id").asString()).isEqualTo(
        db.queryForObject("SELECT id::text FROM departments", String.class));
    assertThat(c.create(Map.of("name", "换了内容"), key).message()).contains("内容改过了");
    assertThat(c.call("POST", "/departments", Map.of("name", "没带编号")).code()).isEqualTo(40001);
  }

  // ———— 操作日志、越界写表 ————

  @Test
  void 成功和失败的操作都有日志_不含密码() throws Exception {
    Client c = boss();
    c.create(Map.of("name", "记一笔"), key());
    new Client().login("viewer", PASSWORD).create(Map.of("name", "没权限"), key());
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

  static final byte[] PNG = java.util.Base64.getDecoder().decode(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

  Reply upload(Client c, String name, byte[] body) throws Exception {
    String b = "----park";
    byte[] head = ("--" + b + "\r\nContent-Disposition: form-data; name=\"bizType\"\r\n\r\nevent\r\n--" + b
        + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + name
        + "\"\r\nContent-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8);
    byte[] tail = ("\r\n--" + b + "--\r\n").getBytes(StandardCharsets.UTF_8);
    byte[] all = java.nio.ByteBuffer.allocate(head.length + body.length + tail.length).put(head).put(body).put(tail).array();
    return c.call("POST", "/files", all, "Content-Type", "multipart/form-data; boundary=" + b);
  }

  @Test
  void 附件传上去能原样取回_别人看不到_假图片传不了() throws Exception {
    Client c = boss();
    Reply up = upload(c, "现场.png", PNG);
    assertThat(up.code()).as(up.toString()).isZero();
    String path = up.data().get("url").asString().replace("/api/v1", "");
    HttpResponse<byte[]> down = c.raw("GET", path, null);
    assertThat(down.body()).isEqualTo(PNG);
    assertThat(down.headers().firstValue("Content-Type")).contains("image/png");
    assertThat(new Client().login("guard", PASSWORD).call("GET", path, null).code()).isEqualTo(40401);
    assertThat(upload(c, "网页.png", "<script>alert(1)</script>".getBytes()).code()).isEqualTo(40001);
  }

  // ———— 推送 ————

  class Socket implements WebSocket.Listener {
    final BlockingQueue<String> got = new LinkedBlockingQueue<>();
    final CompletableFuture<Integer> closed = new CompletableFuture<>();

    WebSocket open(Client c, String topics) throws Exception {
      WebSocket s = HTTP.newWebSocketBuilder().header("Cookie", c.cookie == null ? "a=b" : c.cookie)
          .buildAsync(URI.create("ws://127.0.0.1:" + port + "/ws"), this).get(5, TimeUnit.SECONDS);
      s.sendText("{\"topics\":" + topics + "}", true).join();
      return s;
    }

    @Override
    public CompletionStage<?> onText(WebSocket s, CharSequence d, boolean last) {
      got.add(d.toString());
      s.request(1);
      return null;
    }

    @Override
    public CompletionStage<?> onClose(WebSocket s, int code, String reason) {
      closed.complete(code);
      return null;
    }

    String next() throws InterruptedException {
      return got.poll(3, TimeUnit.SECONDS);
    }
  }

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
}
