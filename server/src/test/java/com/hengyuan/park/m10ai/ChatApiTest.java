package com.hengyuan.park.m10ai;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

class ChatApiTest extends ApiTestBase {
  @Autowired AnalysisService analysis;
  private HttpServer server;
  private final List<String> got = new CopyOnWriteArrayList<>();
  /** 每段一行；开头是 JSON: 的表示不分段，整个返回 */
  private volatile String[] pieces;
  private volatile boolean cut;
  private volatile long delay;

  @BeforeEach
  void start() throws Exception {
    clean();
    FakeSources.on = true;
    pieces = new String[] {"<think>想一想", "</think>", "今天用电 ", "1234.5 kWh。", "\n【来", "源:测试能源】"};
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.createContext("/", x -> {
      String body = new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
      got.add(body);
      boolean stream = JSON.readTree(body).get("stream").asBoolean() && !pieces[0].startsWith("JSON:");
      x.getResponseHeaders().add("Content-Type", stream ? "text/event-stream" : "application/json");
      x.sendResponseHeaders(200, 0);
      try (var out = x.getResponseBody()) {
        Thread.sleep(delay);
        if (!stream) {
          out.write(JSON.writeValueAsBytes(Map.of("choices", List.of(Map.of("message",
              Map.of("content", String.join("", pieces).replace("JSON:", "")))))));
          return;
        }
        for (String piece : pieces) {
          String p = piece.replace("测试能源】", number(body, "测试能源") + "】");
          out.write(("data: " + JSON.writeValueAsString(Map.of("choices", List.of(Map.of("delta", Map.of("content", p))))) + "\n\n")
              .getBytes(StandardCharsets.UTF_8));
          out.flush();
        }
        if (!cut) out.write("data: [DONE]\n\n".getBytes(StandardCharsets.UTF_8));
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
      }
    });
    server.start();
  }

  @AfterEach
  void clean() {
    if (server != null) server.stop(0);
    FakeSources.on = false;
    FakeSources.broken = false;
    for (String t : List.of("chat_messages", "chat_sessions", "reports", "ai_call_logs", "ai_model_evaluations", "ai_models")) {
      db.update("DELETE FROM " + t);
    }
  }

  /** 这块数据在给模型的话里排第几。真来源也在，次序不固定，按标题找。 */
  private static String number(String body, String title) {
    var m = java.util.regex.Pattern.compile("\"序号\":(\\d+),\"内容\":\"" + title).matcher(body.replace("\\\"", "\""));
    return m.find() ? m.group(1) : "";
  }

  private static JsonNode section(Reply r, String title) {
    for (JsonNode s : r.data().at("/content/sections")) if (s.get("title").asString().equals(title)) return s;
    throw new AssertionError("日报里没有 " + title + "：" + r.data());
  }

  private void model() {
    db.update("INSERT INTO ai_models (name, kind, base_url, model_code, version, needs_key, status) VALUES "
        + "('测试模型', 'CHAT', ?, 'qwen', '1', false, 'ENABLED')", "http://127.0.0.1:" + server.getAddress().getPort());
  }

  record Event(String name, JsonNode data) {}

  private static List<Event> ask(Client c, String sessionId, String text) throws Exception {
    Map<String, Object> body = new HashMap<>(Map.of("content", text));
    if (sessionId != null) body.put("sessionId", sessionId);
    var r = c.raw("POST", "/ai/chat/messages", body);
    assertThat(r.headers().firstValue("Content-Type").orElse("")).startsWith("text/event-stream");
    return new String(r.body(), StandardCharsets.UTF_8).lines().collect(java.util.stream.Collectors.collectingAndThen(
        java.util.stream.Collectors.toList(), lines -> {
          List<Event> out = new java.util.ArrayList<>();
          for (int i = 0; i + 1 < lines.size(); i += 3) {
            out.add(new Event(lines.get(i).substring(7), JSON.readTree(lines.get(i + 1).substring(6))));
          }
          return out;
        }));
  }

  private static String text(List<Event> events) {
    StringBuilder s = new StringBuilder();
    events.stream().filter(e -> e.name().equals("delta")).forEach(e -> s.append(e.data().get("text").asString()));
    return s.toString();
  }

  private static Event last(List<Event> events) {
    return events.getLast();
  }

  @Test
  void 没配置模型时直说() throws Exception {
    Client c = boss();
    assertThat(c.call("GET", "/ai/chat/status", null).data().get("ready").asBoolean()).isFalse();
    Reply r = c.call("POST", "/ai/chat/messages", Map.of("content", "你好"));
    assertThat(r.code()).isEqualTo(40902);
    assertThat(r.message()).isEqualTo("还没有配置模型");
    assertThat(db.queryForObject("SELECT count(*) FROM chat_sessions", Integer.class)).isZero();
  }

  @Test
  void 逐段回答_去掉思考和来源标记_存下来能接着问() throws Exception {
    model();
    Client c = boss();
    List<Event> e = ask(c, null, "今天用了多少电？");
    assertThat(e.getFirst().name()).isEqualTo("session");
    assertThat(e.stream().filter(x -> x.name().equals("delta")).count()).isEqualTo(2);
    assertThat(text(e)).isEqualTo("今天用电 1234.5 kWh。");
    assertThat(last(e).name()).isEqualTo("done");
    JsonNode sources = e.get(e.size() - 2).data();
    assertThat(sources.size()).isEqualTo(1);
    assertThat(sources.get(0).get("title").asString()).isEqualTo("测试能源");
    assertThat(sources.get(0).get("path").asString()).isEqualTo("#/energy");
    assertThat(got.getFirst()).contains("1234.5").contains("没测到的\\\":null");

    String id = e.getFirst().data().get("sessionId").asString();
    ask(c, id, "昨天呢？");
    assertThat(got.get(1)).contains("今天用了多少电？").contains(FactService.today().minusDays(1).toString());
    JsonNode detail = c.call("GET", "/ai/chat/sessions/" + id, null).data();
    assertThat(detail.get("messages").size()).isEqualTo(4);
    assertThat(detail.at("/messages/1/content").asString()).isEqualTo("今天用电 1234.5 kWh。");
    assertThat(detail.at("/messages/1/sources/0/dataAt").asString()).endsWith("+08:00");
    assertThat(c.call("GET", "/ai/chat/sessions", null).data().at("/items/0/title").asString()).isEqualTo("今天用了多少电？");
    assertThat(db.queryForObject("SELECT count(*) FROM ai_call_logs WHERE scene = 'CHAT' AND succeeded", Integer.class)).isEqualTo(2);
  }

  @Test
  void 模型用了Markdown_不把记号给人看() throws Exception {
    model();
    pieces = new String[] {"#", "# 先处理\n1. *", "*周界", "入侵**，1#", "变压器\n- 看`现场`"};
    Client c = boss();
    List<Event> e = ask(c, null, "先处理什么？");
    assertThat(text(e)).isEqualTo("先处理\n1. 周界入侵，1#变压器\n- 看现场");
    String id = e.getFirst().data().get("sessionId").asString();
    assertThat(c.call("GET", "/ai/chat/sessions/" + id, null).data().at("/messages/1/content").asString()).isEqualTo(text(e));
  }

  @Test
  void 只取提问人有权限看的数据_别人的对话看不到() throws Exception {
    model();
    Client g = new Client().login("guard", PASSWORD);
    List<Event> e = ask(g, null, "用电和在园人数");
    assertThat(got.getFirst()).contains("77").doesNotContain("1234.5").doesNotContain("测试能源");
    String id = e.getFirst().data().get("sessionId").asString();
    Client c = boss();
    assertThat(c.call("GET", "/ai/chat/sessions/" + id, null).code()).isEqualTo(40401);
    assertThat(c.call("DELETE", "/ai/chat/sessions/" + id, null).code()).isEqualTo(40401);
    assertThat(c.call("POST", "/ai/chat/messages", Map.of("sessionId", id, "content", "x")).code()).isEqualTo(40401);
    assertThat(c.call("GET", "/ai/chat/sessions", null).data().get("total").asInt()).isZero();
    assertThat(g.call("DELETE", "/ai/chat/sessions/" + id, null).code()).isZero();
    assertThat(g.call("GET", "/ai/chat/sessions/" + id, null).code()).isEqualTo(40401);
  }

  @Test
  void 中途断了报错_不存半截回答() throws Exception {
    model();
    cut = true;
    Client c = boss();
    List<Event> e = ask(c, null, "你好");
    assertThat(last(e).name()).isEqualTo("error");
    assertThat(last(e).data().get("message").asString()).contains("回答中断");
    assertThat(db.queryForObject("SELECT count(*) FROM chat_messages WHERE role = 'assistant'", Integer.class)).isZero();
    assertThat(db.queryForObject("SELECT count(*) FROM ai_call_logs WHERE NOT succeeded", Integer.class)).isEqualTo(1);
  }

  @Test
  void 不支持逐段的也能用_一个人同时只问一个_有模块取不到会告诉模型() throws Exception {
    model();
    pieces = new String[] {"JSON:一次给完【来源:】"};
    delay = 600;
    FakeSources.broken = true;
    Client c = boss();
    var first = java.util.concurrent.CompletableFuture.supplyAsync(() -> {
      try {
        return ask(c, null, "第一个");
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    });
    Thread.sleep(250);
    assertThat(c.call("POST", "/ai/chat/messages", Map.of("content", "第二个")).code()).isEqualTo(40904);
    assertThat(text(first.join())).isEqualTo("一次给完");
    assertThat(got.getFirst()).contains("有的模块没取到数据");
    assertThat(c.call("POST", "/ai/chat/messages", Map.of("content", "字".repeat(501))).code()).isEqualTo(40001);
  }

  @Test
  void 点停止马上结束_不存回答_能接着问() throws Exception {
    model();
    delay = 5000;
    Client c = boss();
    var first = java.util.concurrent.CompletableFuture.supplyAsync(() -> {
      try {
        return ask(c, null, "第一个");
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    });
    while (got.isEmpty()) Thread.sleep(20);
    Thread.sleep(300);
    long start = System.nanoTime();
    assertThat(c.call("POST", "/ai/chat/stop", null).code()).isZero();
    assertThat(last(first.join()).data().get("message").asString()).isEqualTo("已停止");
    assertThat(java.time.Duration.ofNanos(System.nanoTime() - start).toMillis()).isLessThan(2000);
    assertThat(db.queryForObject("SELECT count(*) FROM chat_messages WHERE role = 'assistant'", Integer.class)).isZero();
    delay = 0;
    assertThat(last(ask(c, null, "再问")).name()).isEqualTo("done");
  }

  @Test
  void 问题里的日期() {
    LocalDate today = LocalDate.of(2027, 1, 2);
    assertThat(FactService.datesIn("现在怎样", today)).containsExactly(today);
    assertThat(FactService.datesIn("和昨天比", today)).containsExactly(today, today.minusDays(1));
    assertThat(FactService.datesIn("12月30日用电", today)).containsExactly(today, LocalDate.of(2026, 12, 30));
    assertThat(FactService.datesIn("2026-12-01 和 2030-01-01、13-45", today)).containsExactly(today, LocalDate.of(2026, 12, 1));
    assertThat(FactService.datesIn("2月30日", today)).containsExactly(today);
  }

  @Test
  void 研判草稿认得出JSON_乱写的报错() throws Exception {
    var d = analysis.parse("<think>{}</think>好的：```json\n{\"riskLevel\":\"HIGH\",\"summary\":\"温度高\",\"causes\":[\"风机停了\",\"\"],\"suggestions\":[\"去看\"]}\n```", "m");
    assertThat(d.riskLevel()).isEqualTo(RiskLevel.HIGH);
    assertThat(d.causes()).containsExactly("风机停了");
    for (String bad : List.of("不知道", "{\"riskLevel\":\"BIG\",\"summary\":\"a\",\"causes\":[\"b\"]}", "{\"riskLevel\":\"LOW\"}")) {
      org.assertj.core.api.Assertions.assertThatThrownBy(() -> analysis.parse(bad, "m")).hasMessageContaining("请重试");
    }
    Client c = boss();
    assertThat(c.call("POST", "/ai/events/999999/analysis-draft", null).code()).isEqualTo(40401);
    assertThat(new Client().login("guard", PASSWORD).call("POST", "/ai/events/1/analysis-draft", null).code()).isEqualTo(40301);
  }

  private static Reply report(Client c, String type, LocalDate date) throws Exception {
    return c.call("POST", "/reports", Map.of("type", type, "reportDate", date.toString()), "Idempotency-Key", key());
  }

  @Test
  void 日报_没有模型也有数字_重复生成存新版本_能导出() throws Exception {
    Client c = boss();
    LocalDate today = FactService.today();
    Reply r = report(c, "DAILY", today);
    assertThat(r.code()).as(r.toString()).isZero();
    assertThat(r.data().at("/content/summary").isNull()).isTrue();
    assertThat(section(r, "测试能源").at("/data/0/value").asDouble()).isEqualTo(1234.5);
    assertThat(r.data().get("typeText").asString()).isEqualTo("日报");
    model();
    pieces = new String[] {"运行平稳。"};
    FakeSources.broken = true;
    r = report(c, "DAILY", today);
    assertThat(r.data().get("version").asInt()).isEqualTo(2);
    assertThat(r.data().at("/content/summary").asString()).isEqualTo("运行平稳。");
    assertThat(r.data().at("/content/incomplete").asBoolean()).isTrue();
    FakeSources.broken = false;
    assertThat(c.call("GET", "/reports?type=DAILY&reportDate=" + today, null).data().get("total").asInt()).isEqualTo(2);

    var x = c.raw("GET", "/reports/" + r.data().get("id").asString() + "/export", null);
    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(x.body()))) {
      var rows = book.getFirstSheet().read();
      assertThat(rows.get(1).getCellText(2)).isEqualTo("运行平稳。");
      var energy = rows.stream().filter(x1 -> x1.getCellText(0).equals("测试能源")).toList();
      assertThat(energy.get(0).getCellAsNumber(2).orElseThrow().doubleValue()).isEqualTo(1234.5);
      assertThat(energy.get(1).getCellText(1)).isEqualTo("没测到的");
      assertThat(energy.get(1).getOptionalCell(2)).isEmpty();
    }
    assertThat(report(c, "WEEKLY", today).code()).isEqualTo(40001);
    assertThat(report(c, "DAILY", today.plusDays(1)).code()).isEqualTo(40001);
    FakeSources.on = false;
    assertThat(report(new Client().login("viewer", PASSWORD), "DAILY", today).message()).contains("没有数据"); // 只有综合态势，哪块都看不了
  }

  @Test
  void 日报按看的人的权限去掉几块() throws Exception {
    model();
    pieces = new String[] {"用电 1234.5 kWh"};
    report(boss(), "DAILY", FactService.today());
    Client v = new Client().login("viewer", PASSWORD); // 只有综合态势
    Reply r = v.call("GET", "/reports", null);
    assertThat(r.data().get("total").asInt()).isEqualTo(1);
    assertThat(r.json().toString()).doesNotContain("1234.5").doesNotContain("测试能源").doesNotContain("测试通行");
    assertThat(r.data().at("/items/0/content/sections").size()).isZero();
    assertThat(v.call("GET", "/reports/" + r.data().at("/items/0/id").asString() + "/export", null).code()).isEqualTo(40301);
    assertThat(new Client().login("guard", PASSWORD).call("GET", "/reports", null).code()).isEqualTo(40301);
  }
}
