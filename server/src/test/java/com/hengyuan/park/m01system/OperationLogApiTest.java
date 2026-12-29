package com.hengyuan.park.m01system;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.log.LogAction;
import java.io.ByteArrayInputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import tools.jackson.databind.JsonNode;

class OperationLogApiTest extends ApiTestBase {
  @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mapping;

  private static String enc(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8);
  }

  private static JsonNode find(Client c, String q) throws Exception {
    Reply r = c.call("GET", "/operation-logs?" + q, null);
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  @Test
  void 登录成功记到本人_失败只记填的账号() throws Exception {
    Client c = boss();
    c.call("POST", "/auth/login", java.util.Map.of("username", "guard", "password", "wrong"));
    JsonNode items = find(c, "keyword=" + enc("登录")).get("items");
    assertThat(items.size()).isEqualTo(2);
    JsonNode failed = items.get(0);
    assertThat(failed.get("username").asString()).isEqualTo("guard");
    assertThat(failed.get("realName").isNull()).isTrue();
    assertThat(failed.get("succeededText").asString()).isEqualTo("失败");
    JsonNode ok = items.get(1);
    assertThat(ok.get("realName").asString()).isEqualTo("测试boss");
    assertThat(ok.get("moduleText").asString()).isEqualTo("系统管理");
    assertThat(ok.get("clientIp").asString()).isEqualTo("127.0.0.1");
    assertThat(ok.get("createdAt").asString()).endsWith("+08:00");
  }

  @Test
  void 按模块_结果_时间_关键字查_导出行数等于总数() throws Exception {
    db.update("INSERT INTO operation_logs (username_snapshot, module, action, target_no, succeeded, created_at) "
        + "SELECT 'old' || g, CASE WHEN g % 2 = 0 THEN 'M04' ELSE 'M05' END, '派单', 'EV-' || g, g % 10 <> 0, "
        + "'2026-01-01T00:00:00+08:00'::timestamptz + g * interval '1 minute' FROM generate_series(0, 249) g");
    Client c = boss();
    assertThat(find(c, "module=M04").get("total").asInt()).isEqualTo(125);
    assertThat(find(c, "module=M04&succeeded=false").get("total").asInt()).isEqualTo(25);
    // 包含开始，不包含结束
    String range = "startAt=" + enc("2026-01-01T01:00:00+08:00") + "&endAt=" + enc("2026-01-01T02:00:00+08:00");
    assertThat(find(c, range).get("total").asInt()).isEqualTo(60);
    assertThat(find(c, range + "&sort=createdAt").at("/items/0/targetNo").asString()).isEqualTo("EV-60");
    assertThat(find(c, "keyword=ev-249").get("total").asInt()).isEqualTo(1);
    Set<String> ids = new HashSet<>();
    for (int p = 1; p <= 3; p++) find(c, "keyword=EV-&pageSize=100&page=" + p).get("items").forEach(i -> ids.add(i.get("id").asString()));
    assertThat(ids).hasSize(250);
    assertThat(c.call("GET", "/operation-logs?startAt=abc", null).code()).isEqualTo(40001);
    assertThat(c.call("GET", "/operation-logs?module=M99", null).code()).isEqualTo(40001);

    var x = c.raw("GET", "/operation-logs/export?keyword=EV-", null);
    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(x.body()))) {
      var rows = book.getFirstSheet().read();
      assertThat(rows).hasSize(251);
      assertThat(rows.get(1).getCellText(3)).isEqualTo("工单");
    }
    assertThat(find(c, "keyword=" + enc("导出操作日志")).get("total").asInt()).isEqualTo(1);
  }

  @Test
  void 不能改不能删_没权限看不了() throws Exception {
    Client c = boss();
    String id = find(c, "").at("/items/0/id").asString();
    assertThat(c.call("DELETE", "/operation-logs/" + id, null).code()).isEqualTo(40401);
    assertThat(c.call("PUT", "/operation-logs/" + id, java.util.Map.of()).code()).isEqualTo(40401);
    Client g = new Client().login("guard", PASSWORD);
    assertThat(g.call("GET", "/operation-logs", null).code()).isEqualTo(40301);
    assertThat(g.call("GET", "/operation-logs/export", null).code()).isEqualTo(40301);
  }

  @Test
  void 每个模块编号都有中文名() {
    mapping.getHandlerMethods().values().forEach(h -> {
      LogAction a = h.getMethodAnnotation(LogAction.class);
      if (a != null) assertThat(LogModule.valueOf(a.module())).isNotNull();
    });
  }
}
