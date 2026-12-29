package com.hengyuan.park;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.common.ws.PushHub;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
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

/**
 * 接口测试都继承它：起真的数据库、Redis、对象存储，从 HTTP 口子进去测。
 * 几个测试类共用一套数据库，每个类只清自己模块的表。每次测试前有 boss（超级管理员）、viewer（只读）、guard（安保）三个账号，
 * 要别的角色用 addUser。
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class ApiTestBase {
  protected static final PostgreSQLContainer PG = new PostgreSQLContainer("postgres:17");
  protected static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8-alpine").withExposedPorts(6379);
  protected static final GenericContainer<?> S3 = new GenericContainer<>("chrislusf/seaweedfs:4.59").withExposedPorts(9000)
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

  protected static final String PASSWORD = "Test-pass-2026";
  protected static final String HASH = new BCryptPasswordEncoder(4).encode(PASSWORD);
  protected static final JsonMapper JSON = JsonMapper.builder().build();
  protected static final HttpClient HTTP = HttpClient.newHttpClient();

  @LocalServerPort protected int port;
  @Autowired protected JdbcTemplate db;
  @Autowired protected PushHub push;

  /** 一个登录着的人。 */
  protected class Client {
    public String cookie;
    public String csrf;

    public Client() {}

    public HttpResponse<byte[]> raw(String method, String path, Object body, String... headers) throws Exception {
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

    public Reply call(String method, String path, Object body, String... headers) throws Exception {
      HttpResponse<byte[]> r = raw(method, path, body, headers);
      return new Reply(r.statusCode(), JSON.readTree(r.body()), r);
    }

    public Client login(String username, String password) throws Exception {
      Reply r = call("POST", "/auth/login", Map.of("username", username, "password", password));
      assertThat(r.code()).as(r.toString()).isZero();
      String set = r.raw().headers().firstValue("Set-Cookie").orElseThrow();
      assertThat(set).contains("HttpOnly").contains("SameSite=Lax");
      cookie = set.split(";")[0];
      csrf = r.data().get("csrfToken").asString();
      return this;
    }
  }

  protected record Reply(int http, JsonNode json, HttpResponse<byte[]> raw) {
    public int code() {
      return json.get("code").asInt();
    }

    public String message() {
      return json.get("message").asString();
    }

    public JsonNode data() {
      return json.get("data");
    }

    @Override
    public String toString() {
      return http + " " + json;
    }
  }

  @BeforeEach
  protected void users() {
    // 只清测试自己建的
    db.update("DELETE FROM operation_logs");
    db.update("DELETE FROM user_sessions");
    db.update("DELETE FROM users WHERE username <> 'admin'");
    db.update("DELETE FROM departments");
    addUser("boss", "SUPER_ADMIN");
    addUser("viewer", "VIEWER");
    addUser("guard", "SECURITY_GUARD");
  }

  protected void addUser(String name, String role) {
    db.update("INSERT INTO users (username, password_hash, real_name, role_id, must_change_password) "
        + "SELECT ?, ?, ?, id, false FROM roles WHERE code = ?", name, HASH, "测试" + name, role);
  }

  protected Client boss() throws Exception {
    return new Client().login("boss", PASSWORD);
  }

  protected static String key() {
    return UUID.randomUUID().toString();
  }

  /** 一张 1×1 的真图片 */
  protected static final byte[] PNG = java.util.Base64.getDecoder().decode(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

  /** 传附件。bizType 例 event、work_order */
  protected Reply upload(Client c, String bizType, String name, byte[] body) throws Exception {
    String b = "----park";
    byte[] head = ("--" + b + "\r\nContent-Disposition: form-data; name=\"bizType\"\r\n\r\n" + bizType + "\r\n--" + b
        + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + name
        + "\"\r\nContent-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8);
    byte[] tail = ("\r\n--" + b + "--\r\n").getBytes(StandardCharsets.UTF_8);
    byte[] all = java.nio.ByteBuffer.allocate(head.length + body.length + tail.length).put(head).put(body).put(tail).array();
    return c.call("POST", "/files", all, "Content-Type", "multipart/form-data; boundary=" + b);
  }

  protected class Socket implements WebSocket.Listener {
    public final BlockingQueue<String> got = new LinkedBlockingQueue<>();
    public final CompletableFuture<Integer> closed = new CompletableFuture<>();

    public Socket() {}

    public WebSocket open(Client c, String topics) throws Exception {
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

    public String next() throws InterruptedException {
      return got.poll(3, TimeUnit.SECONDS);
    }
  }
}
