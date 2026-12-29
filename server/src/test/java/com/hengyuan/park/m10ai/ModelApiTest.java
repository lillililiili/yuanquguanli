package com.hengyuan.park.m10ai;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class ModelApiTest extends ApiTestBase {
  private static final String KEY = "sk-test-abcdef123456";
  private HttpServer server;
  private String base;
  private volatile int status = 200;
  private volatile String reply;
  private final List<String> got = new CopyOnWriteArrayList<>();
  private final List<String> auth = new CopyOnWriteArrayList<>();

  @BeforeEach
  void start() throws Exception {
    System.setProperty("park.model-key-secret", "only-for-test-1234567890");
    clean();
    reply = "{\"choices\":[{\"message\":{\"content\":\"连接正常\"}}],\"usage\":{\"prompt_tokens\":9,\"completion_tokens\":3}}";
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/", x -> {
      got.add(x.getRequestMethod() + " " + x.getRequestURI() + " " + new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
      auth.add(String.valueOf(x.getRequestHeaders().getFirst("Authorization")));
      byte[] b = reply.getBytes(StandardCharsets.UTF_8);
      if (status == 302) x.getResponseHeaders().add("Location", base + "/stolen");
      x.sendResponseHeaders(status, b.length);
      x.getResponseBody().write(b);
      x.close();
    });
    server.start();
    base = "http://127.0.0.1:" + server.getAddress().getPort();
  }

  @AfterEach
  void clean() {
    if (server != null) server.stop(0);
    db.update("DELETE FROM ai_call_logs");
    db.update("DELETE FROM ai_model_evaluations");
    db.update("DELETE FROM ai_models");
  }

  private Map<String, Object> form(String name, String kind) {
    return new HashMap<>(Map.of("name", name, "kind", kind, "version", "1.0", "baseUrl", base, "modelCode", "qwen-14b", "apiKey", KEY));
  }

  private Reply create(Client c, Map<String, Object> body) throws Exception {
    return c.call("POST", "/ai/models", body, "Idempotency-Key", key());
  }

  private String created(Client c, Map<String, Object> body) throws Exception {
    Reply r = create(c, body);
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data().get("id").asString();
  }

  private static String status(Reply r) {
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data().get("status").asString();
  }

  private static JsonNode list(Client c, String q) throws Exception {
    return c.call("GET", "/ai/models?" + q, null).data();
  }

  @Test
  void 登记_测试_启用_停用_删除() throws Exception {
    Client c = boss();
    String id = created(c, form("通义千问", "CHAT"));
    String path = "/ai/models/" + id;
    assertThat(c.call("POST", path + "/enable", null).message()).contains("先测试通过");
    Reply t = c.call("POST", path + "/test", null);
    assertThat(status(t)).isEqualTo("TESTED");
    assertThat(t.data().get("statusText").asString()).isEqualTo("测试通过");
    assertThat(t.data().get("todayCallCount").asInt()).isZero(); // 测试不算业务调用
    assertThat(got).hasSize(1);
    assertThat(got.getFirst()).startsWith("POST /v1/chat/completions").contains("qwen-14b");
    assertThat(auth.getFirst()).isEqualTo("Bearer " + KEY);
    assertThat(status(c.call("POST", path + "/enable", null))).isEqualTo("ENABLED");
    assertThat(c.call("DELETE", path, null).message()).contains("先停用");
    assertThat(status(c.call("POST", path + "/test", null))).isEqualTo("ENABLED"); // 启用时再测，通过就不变
    assertThat(status(c.call("POST", path + "/disable", null))).isEqualTo("TESTED");
    assertThat(c.call("DELETE", path, null).code()).isZero();
    assertThat(list(c, "").get("total").asInt()).isZero();
    created(c, form("通义千问", "CHAT")); // 删了可以重新登记
    assertThat(db.queryForMap("SELECT * FROM ai_call_logs ORDER BY id LIMIT 1")).containsEntry("scene", "TEST")
        .containsEntry("input_tokens", 9).containsEntry("succeeded", true);
  }

  @Test
  void 密钥加密存_不返回_不进日志() throws Exception {
    Client c = boss();
    Reply r = create(c, form("通义千问", "CHAT"));
    assertThat(r.data().get("hasApiKey").asBoolean()).isTrue();
    assertThat(r.json().toString()).doesNotContain(KEY).doesNotContain("Encrypted");
    assertThat(db.queryForObject("SELECT api_key_encrypted FROM ai_models", String.class)).doesNotContain(KEY).hasSizeGreaterThan(40);
    assertThat(db.queryForList("SELECT * FROM operation_logs").toString()).doesNotContain(KEY);
  }

  @Test
  void 服务器没设加密口令时存不了密钥_不要密钥的能存() throws Exception {
    System.setProperty("park.model-key-secret", "");
    Client c = boss();
    Map<String, Object> body = form("通义千问", "CHAT");
    assertThat(create(c, body).message()).contains("服务器没设置加密密钥");
    assertThat(list(c, "").get("total").asInt()).isZero();
    body.put("needsKey", false);
    body.remove("apiKey");
    created(c, body);
  }

  @Test
  void 改连接信息要重新测试_改名字不用_换主机要重填密钥() throws Exception {
    Client c = boss();
    Map<String, Object> body = form("通义千问", "CHAT");
    String path = "/ai/models/" + created(c, body);
    c.call("POST", path + "/test", null);
    c.call("POST", path + "/enable", null);
    body.remove("apiKey");
    body.put("name", "通义千问内网版");
    Reply r = c.call("PUT", path, body);
    assertThat(status(r)).isEqualTo("ENABLED");
    assertThat(r.data().get("hasApiKey").asBoolean()).isTrue();
    body.put("modelCode", "qwen-72b");
    r = c.call("PUT", path, body);
    assertThat(status(r)).isEqualTo("UNTESTED");
    assertThat(r.data().get("lastTestedAt").isNull()).isTrue();
    body.put("baseUrl", "http://127.0.0.1:1");
    assertThat(status(c.call("PUT", path, body))).isEqualTo("NEED_KEY");
    assertThat(c.call("POST", path + "/test", null).message()).contains("先填密钥");
    body.put("needsKey", false);
    assertThat(status(c.call("PUT", path, body))).isEqualTo("UNTESTED");
    assertThat(c.call("POST", path + "/test", null).data().get("lastTestError").asString()).contains("连不上");
    body.put("baseUrl", "");
    assertThat(status(c.call("PUT", path, body))).isEqualTo("UNCONFIGURED");
  }

  @Test
  void 测试失败说清原因_不带对方返回的内容() throws Exception {
    Client c = boss();
    String path = "/ai/models/" + created(c, form("通义千问", "CHAT"));
    reply = "{\"secret\":\"内部信息\"}";
    for (Map.Entry<Integer, String> e : Map.of(401, "密钥不对", 404, "没找到接口", 500, "模型服务出错", 302, "拒绝了请求", 200, "看不懂").entrySet()) {
      status = e.getKey();
      Reply r = c.call("POST", path + "/test", null);
      assertThat(status(r)).isEqualTo("TEST_FAILED");
      assertThat(r.data().get("lastTestError").asString()).contains(e.getValue());
      assertThat(r.json().toString()).doesNotContain("内部信息");
    }
    assertThat(got).noneMatch(g -> g.contains("stolen")); // 不跟着跳转走
  }

  @Test
  void 别的模型只看地址通不通() throws Exception {
    Client c = boss();
    Map<String, Object> body = form("负荷预测", "FORECAST");
    body.put("needsKey", false);
    status = 404;
    String path = "/ai/models/" + created(c, body);
    assertThat(status(c.call("POST", path + "/test", null))).isEqualTo("TESTED");
    assertThat(got.getFirst()).startsWith("GET /");
    assertThat(auth.getFirst()).isEqualTo("null");
  }

  @Test
  void 对话模型只启用一个_别的种类互不影响() throws Exception {
    Client c = boss();
    String a = "/ai/models/" + created(c, form("甲", "CHAT"));
    String b = "/ai/models/" + created(c, form("乙", "CHAT"));
    String d = "/ai/models/" + created(c, form("丙", "DETECT"));
    for (String p : List.of(a, b, d)) {
      c.call("POST", p + "/test", null);
      assertThat(status(c.call("POST", p + "/enable", null))).isEqualTo("ENABLED");
    }
    JsonNode on = list(c, "status=ENABLED").get("items");
    assertThat(on.size()).isEqualTo(2);
    assertThat(on.get(0).get("name").asString()).isEqualTo("乙");
    assertThat(list(c, "kind=CHAT").get("total").asInt()).isEqualTo(2);
  }

  @Test
  void 评测要有样本数_列表显示最近一次() throws Exception {
    Client c = boss();
    String path = "/ai/models/" + created(c, form("行为识别", "DETECT")) + "/evaluations";
    assertThat(list(c, "").at("/items/0/evaluation").isNull()).isTrue();
    Map<String, Object> e = new HashMap<>(Map.of("datasetName", "一期录像", "sampleCount", 200, "metric", "ACCURACY", "value", 86.5,
        "evaluatedAt", "2026-12-02T10:00:00+08:00"));
    assertThat(c.call("POST", path, e, "Idempotency-Key", key()).code()).isZero();
    e.put("value", 80);
    e.put("evaluatedAt", "2026-12-01T10:00:00+08:00"); // 后补的旧评测
    c.call("POST", path, e, "Idempotency-Key", key());
    JsonNode v = list(c, "").at("/items/0/evaluation");
    assertThat(v.get("value").asDouble()).isEqualTo(86.5);
    assertThat(v.get("metricText").asString()).isEqualTo("准确率");
    assertThat(c.call("GET", path, null).data().size()).isEqualTo(2);
    e.put("value", 101);
    assertThat(c.call("POST", path, e, "Idempotency-Key", key()).data().at("/fieldErrors/value").asString()).contains("100");
    e.put("sampleCount", 0);
    e.put("evaluatedAt", "2099-01-01T00:00:00+08:00");
    assertThat(c.call("POST", path, e, "Idempotency-Key", key()).data().get("fieldErrors").propertyNames())
        .containsExactlyInAnyOrder("sampleCount", "evaluatedAt");
  }

  @Test
  void 填错的存不了_重名提示() throws Exception {
    Client c = boss();
    for (String bad : List.of("ftp://a", "abc", "http://u:p@a.com", "http://a.com?key=1", "http://a b")) {
      Map<String, Object> body = form("x", "CHAT");
      body.put("baseUrl", bad);
      assertThat(create(c, body).data().at("/fieldErrors/baseUrl").isMissingNode()).as(bad).isFalse();
    }
    Map<String, Object> body = form("x", "CHAT");
    body.put("modelCode", "");
    assertThat(create(c, body).data().at("/fieldErrors/modelCode").asString()).contains("模型标识");
    created(c, form("x", "CHAT"));
    assertThat(create(c, form("x", "CHAT")).data().at("/fieldErrors/version").asString()).contains("已经登记过");
    Map<String, Object> cloud = form("云", "DETECT");
    cloud.put("baseUrl", "http://169.254.169.254/latest");
    String id = created(c, cloud);
    assertThat(c.call("POST", "/ai/models/" + id + "/test", null).data().get("lastTestError").asString()).contains("不能用");
  }

  @Test
  void 没权限的看不了也改不了() throws Exception {
    Client l = new Client().login("viewer", PASSWORD);
    assertThat(l.call("GET", "/ai/models", null).code()).isEqualTo(40301);
    assertThat(create(l, form("x", "CHAT")).code()).isEqualTo(40301);
    assertThat(l.call("POST", "/ai/models/1/test", null).code()).isEqualTo(40301);
  }
}
