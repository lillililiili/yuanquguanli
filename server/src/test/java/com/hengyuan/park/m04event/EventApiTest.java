package com.hengyuan.park.m04event;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.DataScope;
import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.AlarmReporter.Signal;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.StringRedisTemplate;
import tools.jackson.databind.JsonNode;

/** 事件从发现到归档，连同现场处置。 */
class EventApiTest extends ApiTestBase {
  @Autowired AlarmReporter alarms;
  @Autowired EventFacts facts;
  @Autowired ApplicationEventPublisher bus;
  @Autowired StringRedisTemplate redis;
  long building;
  long device;
  Client duty;
  Client worker;

  @BeforeEach
  void prepare() throws Exception {
    clean();
    building = db.queryForObject("INSERT INTO buildings (code, name, floor_count) VALUES ('T4','1号配电房',1) RETURNING id", Long.class);
    long floor = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?, 1, '1F') RETURNING id", Long.class, building);
    device = db.queryForObject("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id) "
        + "SELECT 'T4-ENV-001', '温度传感器', 'ENV', id, ?, ? FROM subsystems WHERE code = 'BA' RETURNING id", Long.class, building, floor);
    addUser("duty", "DISPATCHER");
    addUser("worker", "MAINTAINER");
    addUser("other", "MAINTAINER");
    duty = new Client().login("duty", PASSWORD);
    worker = new Client().login("worker", PASSWORD);
  }

  @AfterEach
  void clean() {
    for (String t : List.of("work_order_logs", "work_orders", "notifications", "event_linkages", "event_timelines", "event_analyses",
        "alarm_signals", "events", "event_rules")) db.update("DELETE FROM " + t);
    db.update("DELETE FROM files WHERE biz_type = 'work_order'");
    db.update("DELETE FROM devices WHERE asset_no = 'T4-ENV-001'");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code = 'T4')");
    db.update("DELETE FROM buildings WHERE code = 'T4'");
  }

  long user(String name) {
    return db.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, name);
  }

  /** 带上最新 version 提交。 */
  Reply act(Client c, JsonNode event, String action, Map<String, Object> body) throws Exception {
    Map<String, Object> b = new HashMap<>(body);
    b.putIfAbsent("version", event.get("version").asInt());
    return c.call("POST", "/events/" + event.get("id").asString() + "/" + action, b, "Idempotency-Key", key());
  }

  JsonNode ok(Reply r) {
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  JsonNode create() throws Exception {
    return ok(duty.call("POST", "/events", Map.of("title", "变压器室温度过高", "category", "ENVIRONMENT", "level", "URGENT",
        "deviceId", String.valueOf(device)), "Idempotency-Key", key()));
  }

  JsonNode dispatched() throws Exception {
    JsonNode e = ok(act(duty, create(), "analysis", Map.of("riskLevel", "HIGH", "summary", "排风机停转",
        "causes", List.of(Map.of("text", "排风机电流为 0", "weightPct", 60)), "suggestions", List.of("检查排风机"))));
    e = ok(act(duty, e, "notify", Map.of("receiverIds", List.of(user("worker")), "channels", List.of("IN_APP"))));
    return ok(act(duty, e, "dispatch", Map.of("assigneeId", user("worker"), "content", "15 分钟内到场")));
  }

  JsonNode order(JsonNode event) throws Exception {
    return ok(worker.call("GET", "/work-orders/" + event.get("workOrderId").asString(), null));
  }

  Reply step(Client c, JsonNode order, String action, Map<String, Object> body, String key) throws Exception {
    Map<String, Object> b = new HashMap<>(body);
    b.putIfAbsent("version", order.get("version").asInt());
    return c.call("POST", "/work-orders/" + order.get("id").asString() + "/" + action, b, "Idempotency-Key", key);
  }

  JsonNode refresh(JsonNode event) throws Exception {
    return ok(duty.call("GET", "/events/" + event.get("id").asString(), null));
  }

  @Test
  void 只读视图能查到告警对应的事件() {
    alarms.report(new Signal("PERIMETER", "zone-1", "SECURITY", "IMPORTANT", "东侧围栏报警", "有人翻越", device, null, null, null, OffsetDateTime.now()));
    assertThat(db.queryForMap("SELECT s.event_no = e.event_no AS same, s.event_status, e.category, e.building_id "
        + "FROM v_alarm_signals s JOIN v_events e USING (event_id) WHERE s.source = 'PERIMETER'"))
        .containsEntry("same", true).containsEntry("event_status", "PENDING_ANALYSIS").containsEntry("category", "SECURITY")
        .containsEntry("building_id", building);
  }

  // ———— 主流程 ————

  @Test
  void 从登记走到归档_中间退回一次() throws Exception {
    JsonNode e = create();
    assertThat(e.get("eventNo").asString()).matches("EV-\\d{8}-001");
    assertThat(e.get("statusText").asString()).isEqualTo("待研判");
    assertThat(e.get("buildingName").asString()).isEqualTo("1号配电房");
    assertThat(e.get("assetNo").asString()).isEqualTo("T4-ENV-001");
    assertThat(e.at("/linkages/0/statusText").asString()).isEqualTo("未接入");
    assertThat(act(duty, e, "dispatch", Map.of("assigneeId", user("worker"))).code()).isEqualTo(40902); // 不能跳步

    e = dispatched();
    assertThat(e.get("statusText").asString()).isEqualTo("待接单");
    assertThat(e.at("/analysis/causes/0/weightPct").asInt()).isEqualTo(60);
    JsonNode o = order(e);
    assertThat(o.get("orderNo").asString()).isEqualTo(e.get("workOrderNo").asString()).matches("WO-\\d{8}-001");
    assertThat(o.at("/allowedActions/0").asString()).isEqualTo("ACCEPT");
    assertThat(step(duty, o, "accept", Map.of(), key()).code()).isEqualTo(40401); // 不能替人接单
    assertThat(step(boss(), o, "accept", Map.of(), key()).code()).isEqualTo(40401);

    o = ok(step(worker, o, "accept", Map.of(), key()));
    assertThat(refresh(e).get("statusText").asString()).isEqualTo("前往现场");
    assertThat(step(worker, o, "submit", Map.of("result", "没到场就提交"), key()).code()).isEqualTo(40902);
    o = ok(step(worker, o, "arrive", Map.of(), key()));
    String photo = ok(upload(worker, "work_order", "现场.png", PNG)).get("id").asString();
    o = ok(step(worker, o, "submit", Map.of("result", "换了接触器", "fileIds", List.of(photo)), key()));
    assertThat(o.get("statusText").asString()).isEqualTo("待复核");
    assertThat(o.get("allowedActions").size()).isZero();

    e = refresh(e);
    assertThat(e.get("statusText").asString()).isEqualTo("待复核");
    assertThat(e.at("/files/0/id").asString()).isEqualTo(photo);
    assertThat(e.at("/files/0/attachedAt").isNull()).isFalse();
    assertThat(duty.raw("GET", "/files/" + photo, null).statusCode()).isEqualTo(200);
    assertThat(new Client().login("other", PASSWORD).raw("GET", "/files/" + photo, null).statusCode()).isEqualTo(404);
    assertThat(act(duty, e, "review", Map.of("passed", false)).data().at("/fieldErrors/comment").asString()).isEqualTo("请填退回原因");
    e = ok(act(duty, e, "review", Map.of("passed", false, "comment", "温度没降下来")));
    assertThat(e.get("statusText").asString()).isEqualTo("处置中");
    assertThat(e.get("returnCount").asInt()).isEqualTo(1);

    o = order(e);
    assertThat(o.at("/allowedActions/0").asString()).isEqualTo("SUBMIT"); // 退回后不用重新接单
    ok(step(worker, o, "submit", Map.of("result", "又换了电机"), key()));
    e = ok(act(duty, refresh(e), "review", Map.of("passed", true)));
    assertThat(e.get("handleResult").asString()).isEqualTo("又换了电机");
    e = ok(act(duty, e, "archive", Map.of()));
    assertThat(e.get("statusText").asString()).isEqualTo("已归档");
    assertThat(e.get("closeTypeText").asString()).isEqualTo("正常处置");
    assertThat(e.get("allowedActions").size()).isZero();
    assertThat(order(e).get("statusText").asString()).isEqualTo("已完成");
    List<String> steps = new ArrayList<>();
    e.get("timelines").forEach(t -> steps.add(t.get("action").asString()));
    assertThat(steps).containsExactly("发现", "研判", "通知", "派单", "接单", "到场", "提交结果", "复核退回", "提交结果", "复核通过", "归档");
    assertThat(act(duty, e, "false-alarm", Map.of("reason", "再改")).code()).isEqualTo(40902); // 归档后不能改
  }

  @Test
  void 归档后能导出和下载归档包_助手拿到的数对得上() throws Exception {
    JsonNode e = dispatched();
    JsonNode o = ok(step(worker, order(e), "accept", Map.of(), key()));
    o = ok(step(worker, o, "arrive", Map.of(), key()));
    String photo = ok(upload(worker, "work_order", "现场/1.png", PNG)).get("id").asString();
    ok(step(worker, o, "submit", Map.of("result", "换了<接触器>", "fileIds", List.of(photo)), key()));
    String pack = "/events/" + e.get("id").asString() + "/package";
    assertThat(duty.call("GET", pack, null).code()).isEqualTo(40902);
    var today = java.time.LocalDate.now(com.hengyuan.park.common.json.JsonConfig.BEIJING);
    var all = person("duty");
    assertThat(facts.facts(today, all).get(0).data()).containsEntry("新增事件 件", 1L).containsEntry("没归档的事件 件", 1L).containsEntry("新增紧急事件 件", 1L);
    assertThat(facts.facts(today, all).get(1).data().toString()).contains("变压器室温度过高").contains("待复核");
    assertThat(facts.facts(today, person("other"))).isEmpty();
    assertThat(facts.facts(today.minusDays(1), all)).isEmpty();
    e = ok(act(duty, refresh(e), "review", Map.of("passed", true)));
    ok(act(duty, e, "archive", Map.of()));
    assertThat(facts.facts(today, all)).hasSize(1);
    assertThat(facts.facts(today, all).getFirst().data()).containsEntry("没归档的事件 件", 0L).containsEntry("当天归档 件", 1L);

    byte[] zip = duty.raw("GET", pack, null).body();
    Map<String, byte[]> inside = new HashMap<>();
    try (var in = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(zip), StandardCharsets.UTF_8)) {
      for (var x = in.getNextEntry(); x != null; x = in.getNextEntry()) inside.put(x.getName(), in.readAllBytes());
    }
    assertThat(inside).hasSize(2);
    assertThat(new String(inside.get("处置记录.html"), StandardCharsets.UTF_8)).contains("变压器室温度过高", "换了&lt;接触器&gt;", "复核通过", "现场照片/1-")
        .doesNotContain("null");
    assertThat(inside.values()).anyMatch(b -> java.util.Arrays.equals(b, PNG));
    assertThat(duty.raw("GET", "/events/export?scope=ARCHIVED", null).headers().firstValue("Content-Type").orElse("")).contains("spreadsheet");
    assertThat(worker.call("GET", pack, null).code()).isEqualTo(40301);
  }

  CurrentUser person(String name) {
    DataScope scope = name.equals("duty") ? DataScope.ALL : DataScope.OWN;
    return new CurrentUser(user(name), name, name, null, "X", "X", scope, java.util.Set.of(), false, 0);
  }

  @Test
  void 消息只看自己的_能标已读() throws Exception {
    dispatched();
    JsonNode mine = ok(worker.call("GET", "/notifications?unread=true", null));
    int n = mine.get("total").asInt();
    assertThat(n).isGreaterThanOrEqualTo(2); // 预警、新工单
    String first = mine.at("/items/0/id").asString();
    ok(duty.call("PUT", "/notifications/read", Map.of("ids", List.of(first)))); // 别人的标不了
    assertThat(ok(worker.call("PUT", "/notifications/read", Map.of("ids", List.of(first)))).get("unreadCount").asInt()).isEqualTo(n - 1);
    assertThat(ok(worker.call("PUT", "/notifications/read", Map.of())).get("unreadCount").asInt()).isZero();
    assertThat(ok(worker.call("GET", "/notifications", null)).get("total").asInt()).isEqualTo(n);
  }

  @Test
  void 误报要填原因_工单一起关闭() throws Exception {
    JsonNode e = dispatched();
    JsonNode o = ok(step(worker, order(e), "accept", Map.of(), key()));
    e = refresh(e);
    assertThat(act(duty, e, "false-alarm", Map.of("reason", " ")).code()).isEqualTo(40001);
    e = ok(act(duty, e, "false-alarm", Map.of("reason", "传感器校准")));
    assertThat(e.get("closeTypeText").asString()).isEqualTo("误报");
    assertThat(e.get("falseAlarmReason").asString()).isEqualTo("传感器校准");
    o = order(e);
    assertThat(o.get("statusText").asString()).isEqualTo("已关闭");
    assertThat(o.get("closeReason").asString()).isEqualTo("误报");
    assertThat(step(worker, o, "arrive", Map.of(), key()).code()).isEqualTo(40902);
    // 没派单的也能直接按误报归档
    assertThat(ok(act(duty, create(), "false-alarm", Map.of("reason", "误触"))).get("statusText").asString()).isEqualTo("已归档");
  }

  // ———— 权限和数据范围 ————

  @Test
  void 没权限看不了_运维只看自己的_领导不能操作() throws Exception {
    JsonNode e = dispatched();
    create();
    String path = "/events/" + e.get("id").asString();
    assertThat(new Client().login("viewer", PASSWORD).call("GET", "/events", null).code()).isEqualTo(40301);
    Client other = new Client().login("other", PASSWORD);
    assertThat(other.call("GET", path, null).code()).isEqualTo(40401);
    assertThat(other.call("GET", "/events", null).data().get("total").asInt()).isZero();
    assertThat(other.call("GET", "/events/counts", null).data().get("total").asInt()).isZero();
    assertThat(other.call("GET", "/work-orders/" + e.get("workOrderId").asString(), null).code()).isEqualTo(40401);
    assertThat(worker.call("GET", "/events", null).data().get("total").asInt()).isEqualTo(1);
    assertThat(worker.call("GET", "/work-orders/mine", null).data().get("total").asInt()).isEqualTo(1);
    assertThat(ok(worker.call("GET", path, null)).get("allowedActions").size()).isZero();
    addUser("chief", "PARK_LEADER");
    Client chief = new Client().login("chief", PASSWORD);
    assertThat(ok(chief.call("GET", path, null)).get("allowedActions").size()).isZero();
    assertThat(act(chief, e, "false-alarm", Map.of("reason", "x")).code()).isEqualTo(40301);
    assertThat(chief.call("GET", "/events/people", null).code()).isEqualTo(40301);
  }

  @Test
  void 用了模型草稿_记下模型名称_重新手填就是人工() throws Exception {
    JsonNode e = ok(act(duty, create(), "analysis", Map.of("riskLevel", "LOW", "summary", "风机停转", "modelName", "测试模型")));
    assertThat(e.at("/analysis/sourceText").asString()).isEqualTo("模型");
    assertThat(e.at("/analysis/modelName").asString()).isEqualTo("测试模型");
    e = ok(act(duty, e, "analysis", Map.of("riskLevel", "LOW", "summary", "接触器坏了")));
    assertThat(e.at("/analysis/sourceText").asString()).isEqualTo("人工");
    assertThat(e.at("/analysis/modelName").isNull()).isTrue();
  }

  @Test
  void 只能派给运维和安保_短信还不能发() throws Exception {
    JsonNode e = ok(act(duty, create(), "analysis", Map.of("riskLevel", "LOW", "summary", "看一下")));
    assertThat(act(duty, e, "notify", Map.of("receiverIds", List.of(user("worker")), "channels", List.of("SMS"))).message()).contains("短信");
    assertThat(act(duty, e, "notify", Map.of("receiverIds", List.of(user("viewer")))).code()).isEqualTo(40001);
    e = ok(act(duty, e, "notify", Map.of("receiverIds", List.of(user("worker")))));
    assertThat(act(duty, e, "dispatch", Map.of("assigneeId", user("duty"))).data().at("/fieldErrors/assigneeId").asString()).contains("运维人员");
    db.update("UPDATE users SET status = 'DISABLED' WHERE username = 'other'");
    assertThat(act(duty, e, "dispatch", Map.of("assigneeId", user("other"))).code()).isEqualTo(40001);
    assertThat(db.queryForObject("SELECT count(*) FROM notifications WHERE receiver_id = ? AND title LIKE '预警%'", Integer.class, user("worker"))).isEqualTo(1);
  }

  // ———— 重复提交和同时修改 ————

  @Test
  void 两个人同时改_后一个要刷新() throws Exception {
    JsonNode e = create();
    ok(act(duty, e, "analysis", Map.of("riskLevel", "LOW", "summary", "甲")));
    assertThat(act(boss(), e, "analysis", Map.of("riskLevel", "LOW", "summary", "乙")).code()).isEqualTo(40901);
  }

  @Test
  void 手机重发同一步只算一次_缓存没了也一样() throws Exception {
    JsonNode o = order(dispatched());
    String key = key();
    OffsetDateTime at = OffsetDateTime.now().plusHours(3); // 手机时间快了
    JsonNode first = ok(step(worker, o, "accept", Map.of("happenedAt", at.toString()), key));
    assertThat(OffsetDateTime.parse(first.get("acceptedAt").asString())).isBefore(OffsetDateTime.now().plusSeconds(5));
    redis.getConnectionFactory().getConnection().serverCommands().flushAll();
    assertThat(ok(step(worker, o, "accept", Map.of("happenedAt", at.toString()), key)).get("version").asInt())
        .isEqualTo(first.get("version").asInt());
    assertThat(db.queryForObject("SELECT count(*) FROM work_order_logs WHERE action = '接单'", Integer.class)).isEqualTo(1);
  }

  // ———— 告警信号 ————

  Signal signal(String no, String level) {
    return new Signal("FIRE", no, "FIRE", level, "烟感报警", "烟雾超标", device, new BigDecimal("0.38"), new BigDecimal("0.30"),
        "dB/m", OffsetDateTime.now());
  }

  int count(String table) {
    return db.queryForObject("SELECT count(*) FROM " + table, Integer.class);
  }

  @Test
  void 同一件事只有一个事件_归档后再报是新的() throws Exception {
    List<CompletableFuture<Void>> all = IntStream.range(0, 10)
        .mapToObj(i -> CompletableFuture.runAsync(() -> alarms.report(signal("S" + i, "NORMAL")))).toList();
    all.forEach(CompletableFuture::join);
    alarms.report(signal("S3", "NORMAL")); // 重复报
    assertThat(count("events")).isEqualTo(1);
    JsonNode e = duty.call("GET", "/events", null).data().at("/items/0");
    assertThat(e.get("signalCount").asInt()).isEqualTo(10);
    assertThat(e.get("sourceText").asString()).isEqualTo("子系统上报");
    assertThat(e.get("triggerValue").asDouble()).isEqualTo(0.38);
    int version = e.get("version").asInt();
    alarms.report(signal("S11", "URGENT"));
    e = refresh(e);
    assertThat(e.get("levelText").asString()).isEqualTo("紧急"); // 更严重的信号会提高等级
    assertThat(e.get("version").asInt()).isEqualTo(version); // 值班员正在填的内容还能提交
    ok(act(duty, e, "false-alarm", Map.of("reason", "试验")));
    alarms.report(signal("S12", "NORMAL"));
    assertThat(count("events")).isEqualTo(2);
  }

  @Test
  void 告警全恢复才记一条_事件不自动归档() throws Exception {
    alarms.report(signal("A", "NORMAL"));
    alarms.report(signal("B", "NORMAL"));
    alarms.recovered("FIRE", "A", OffsetDateTime.now());
    assertThat(db.queryForObject("SELECT count(*) FROM event_timelines WHERE action = '告警恢复'", Integer.class)).isZero();
    alarms.recovered("FIRE", "B", OffsetDateTime.now());
    alarms.recovered("FIRE", "B", OffsetDateTime.now());
    assertThat(db.queryForObject("SELECT count(*) FROM event_timelines WHERE action = '告警恢复'", Integer.class)).isEqualTo(1);
    assertThat(duty.call("GET", "/events?scope=OPEN", null).data().get("total").asInt()).isEqualTo(1);
  }

  void reading(String value, OffsetDateTime at, boolean backfilled) {
    bus.publishEvent(new ReadingsReceived(List.of(new Reading(77, device, "TEMP", value == null ? null : new BigDecimal(value), null,
        value == null ? "MISSING" : "GOOD", at, backfilled))));
  }

  @Test
  void 规则_超过阈值够久才报_补传和缺测不报_恢复后再超再报() throws Exception {
    Map<String, Object> rule = new HashMap<>(Map.of("name", "变压器室高温", "category", "ENVIRONMENT", "level", "IMPORTANT",
        "durationSeconds", 60, "enabled", true,
        "condition", Map.of("pointCode", "TEMP", "operator", "GT", "threshold", 35, "unit", "℃", "deviceId", device)));
    assertThat(duty.call("POST", "/event-rules", rule, "Idempotency-Key", key()).code()).isEqualTo(40301);
    JsonNode r = ok(boss().call("POST", "/event-rules", rule, "Idempotency-Key", key()));
    assertThat(r.get("deviceName").asString()).isEqualTo("温度传感器");
    assertThat(boss().call("POST", "/event-rules", rule, "Idempotency-Key", key()).code()).isEqualTo(40903);

    OffsetDateTime t = OffsetDateTime.now().minusHours(1);
    reading("99", t.minusMinutes(5), true);
    reading("35", t, false); // 等于不算超过
    reading("35.04", t.plusSeconds(10), false);
    reading(null, t.plusSeconds(40), false);
    assertThat(count("events")).isZero();
    reading("36", t.plusSeconds(70), false);
    reading("37", t.plusSeconds(80), false);
    assertThat(count("events")).isEqualTo(1);
    assertThat(count("alarm_signals")).isEqualTo(1);
    JsonNode e = duty.call("GET", "/events", null).data().at("/items/0");
    assertThat(e.get("sourceText").asString()).isEqualTo("规则触发");
    assertThat(e.get("triggerValue").asInt()).isEqualTo(36);

    // 改阈值不影响旧事件
    rule.put("version", r.get("version").asInt());
    rule.put("condition", Map.of("pointCode", "TEMP", "operator", "GT", "threshold", 40, "unit", "℃"));
    ok(boss().call("PUT", "/event-rules/" + r.get("id").asString(), rule));
    assertThat(refresh(e).get("threshold").asInt()).isEqualTo(35);
    reading("39", t.plusSeconds(90), false); // 按新阈值算恢复
    assertThat(db.queryForObject("SELECT count(*) FROM alarm_signals WHERE recovered_at IS NOT NULL", Integer.class)).isEqualTo(1);
    reading("41", t.plusSeconds(100), false);
    reading("41", t.plusSeconds(160), false);
    assertThat(count("events")).isEqualTo(1); // 没归档，并进原来的事件
    e = refresh(e);
    assertThat(e.get("signalCount").asInt()).isEqualTo(2);
    assertThat(e.get("signals").size()).isEqualTo(2);
    assertThat(e.at("/signals/0/value").asInt()).isEqualTo(41);
    assertThat(e.at("/signals/0/recoveredAt").isNull()).isTrue();
    assertThat(e.at("/signals/1/recoveredAt").isNull()).isFalse();
  }

  @Test
  void 室外也能登记_围栏报警写防区名() throws Exception {
    Map<String, Object> q = new HashMap<>(Map.of("title", "路灯不亮", "category", "DEVICE", "level", "NORMAL"));
    assertThat(duty.call("POST", "/events", q, "Idempotency-Key", key()).data().at("/fieldErrors/buildingId").asString()).isEqualTo("请选位置");
    q.put("outdoorPlace", "停车场");
    JsonNode e = ok(duty.call("POST", "/events", q, "Idempotency-Key", key()));
    assertThat(e.get("buildingName").asString()).isEqualTo("停车场");
    assertThat(e.get("buildingId").isNull()).isTrue();
    alarms.report(new Signal("PERIMETER", "zone-9", "SECURITY", "URGENT", "东侧围栏报警", "Z09 防区报警", null, null, null, null,
        OffsetDateTime.now(), "东侧围栏"));
    assertThat(duty.call("GET", "/events?category=SECURITY", null).data().at("/items/0/buildingName").asString()).isEqualTo("东侧围栏");
  }

  @Test
  void 选人时看得到手上几单_打开单据通知就算已读() throws Exception {
    JsonNode e = dispatched();
    JsonNode people = ok(duty.call("GET", "/events/people", null));
    for (JsonNode p : people) {
      assertThat(p.get("openCount").asInt()).isEqualTo(p.get("id").asLong() == user("worker") ? 1 : 0);
    }
    int before = worker.call("GET", "/notifications?unread=true", null).data().get("total").asInt();
    long order = db.queryForObject("SELECT count(*) FROM notifications WHERE biz_type = 'work_order' AND receiver_id = ?", Long.class, user("worker"));
    Reply r = worker.call("PUT", "/notifications/read", Map.of("bizType", "work_order", "bizId", e.get("workOrderId").asString()));
    assertThat(r.data().get("unreadCount").asLong()).isEqualTo(before - order);
    assertThat(order).isPositive();
  }

  @Test
  void 归档时还在超限_先提醒_归档后重新报一条() throws Exception {
    ok(boss().call("POST", "/event-rules", Map.of("name", "变压器油温高", "category", "DEVICE", "level", "IMPORTANT", "durationSeconds", 60,
        "enabled", true, "condition", Map.of("pointCode", "TEMP", "operator", "GT", "threshold", 85, "unit", "℃", "deviceId", device)),
        "Idempotency-Key", key()));
    OffsetDateTime t = OffsetDateTime.now();
    reading("97", t.minusMinutes(5), false);
    reading("97", t.minusMinutes(3), false);
    JsonNode e = refresh(duty.call("GET", "/events", null).data().at("/items/0"));
    assertThat(e.get("alarmActive").asBoolean()).isTrue();
    assertThat(e.get("unit").asString()).isEqualTo("℃");
    assertThat(e.at("/impact/scopeText").asString()).isIn("同一房间", "同一楼层", "整栋楼");
    assertThat(e.at("/impact/deviceCount").asInt()).isPositive();
    ok(act(duty, e, "false-alarm", Map.of("reason", "试验")));
    reading("97", t.minusSeconds(1), false); // 归档前的读数不算
    reading("97", t.plusSeconds(30), false); // 归档后还没够 60 秒
    assertThat(count("events")).isEqualTo(1);
    reading("97", t.plusSeconds(90), false);
    reading("97", t.plusSeconds(100), false);
    assertThat(count("events")).isEqualTo(2);
    JsonNode again = refresh(duty.call("GET", "/events?scope=OPEN", null).data().at("/items/0"));
    assertThat(again.get("triggerValue").asInt()).isEqualTo(97);
    assertThat(again.get("signalCount").asInt()).isEqualTo(1);
    reading("80", t.plusSeconds(110), false);
    assertThat(refresh(again).get("alarmActive").asBoolean()).isFalse();
    assertThat(db.queryForObject("SELECT count(*) FROM alarm_signals WHERE recovered_at IS NULL", Integer.class)).isZero(); // 归档前那条也恢复了
    ok(act(duty, refresh(again), "false-alarm", Map.of("reason", "试验")));
    reading("80", t.plusSeconds(300), false);
    assertThat(count("events")).isEqualTo(2); // 恢复了就不再报
  }

  @Test
  void 归档后没够时间就降下来_也算恢复_再超再报() throws Exception {
    ok(boss().call("POST", "/event-rules", Map.of("name", "变压器油温高", "category", "DEVICE", "level", "IMPORTANT", "durationSeconds", 60,
        "enabled", true, "condition", Map.of("pointCode", "TEMP", "operator", "GT", "threshold", 85, "unit", "℃", "deviceId", device)),
        "Idempotency-Key", key()));
    OffsetDateTime t = OffsetDateTime.now();
    reading("97", t.minusMinutes(5), false);
    reading("97", t.minusMinutes(3), false);
    JsonNode e = refresh(duty.call("GET", "/events", null).data().at("/items/0"));
    ok(act(duty, e, "false-alarm", Map.of("reason", "试验")));
    reading("97", t.plusSeconds(30), false);
    reading("80", t.plusSeconds(40), false);
    reading("80", t.plusSeconds(400), false);
    assertThat(db.queryForObject("SELECT count(*) FROM v_point_alarm", Integer.class)).isZero();
    reading("97", t.plusSeconds(500), false);
    reading("97", t.plusSeconds(560), false);
    assertThat(count("events")).isEqualTo(2);
  }

  @Test
  void 告警时规则换了测点_原来的不再算告警() throws Exception {
    Map<String, Object> q = new HashMap<>(Map.of("name", "变压器油温高", "category", "DEVICE", "level", "IMPORTANT", "durationSeconds", 0,
        "enabled", true, "condition", Map.of("pointCode", "TEMP", "operator", "GT", "threshold", 85, "unit", "℃", "deviceId", device)));
    JsonNode r = ok(boss().call("POST", "/event-rules", q, "Idempotency-Key", key()));
    OffsetDateTime t = OffsetDateTime.now();
    reading("97", t.minusMinutes(3), false);
    assertThat(count("events")).isEqualTo(1);
    q.put("version", r.get("version").asInt());
    q.put("condition", Map.of("pointCode", "OTHER", "operator", "GT", "threshold", 85, "unit", "℃", "deviceId", device));
    ok(boss().call("PUT", "/event-rules/" + r.get("id").asString(), q));
    reading("20", t.minusMinutes(2), false);
    assertThat(db.queryForObject("SELECT count(*) FROM v_point_alarm", Integer.class)).isZero();
    JsonNode e = refresh(duty.call("GET", "/events", null).data().at("/items/0"));
    assertThat(e.get("alarmActive").asBoolean()).isFalse();
    assertThat(e.get("timelines").toString()).contains("告警规则换了测点或设备");
  }

  // ———— 列表、统计、推送 ————

  @Test
  void 列表_统计_查询条件一致() throws Exception {
    db.update("INSERT INTO events (event_no, title, category, level, source, status, dedup_key, occurred_at, close_type, building_id) "
        + "SELECT 'EV-T-' || g, '事件' || g, CASE WHEN g % 2 = 0 THEN 'FIRE' ELSE 'ENERGY' END, 'NORMAL', 'MANUAL', "
        + "CASE WHEN g <= 5 THEN 'ARCHIVED' ELSE 'PENDING_ANALYSIS' END, 'T' || g, now() - g * interval '1 hour', "
        + "CASE WHEN g <= 5 THEN 'HANDLED' END, ? FROM generate_series(1, 30) g", building);
    assertThat(duty.call("GET", "/events?pageSize=10&page=2", null).data().get("items").size()).isEqualTo(10);
    for (String q : List.of("scope=OPEN", "scope=ARCHIVED", "category=FIRE", "buildingId=" + building, "scope=OPEN&category=FIRE",
        "keyword=" + URLEncoder.encode("事件1", StandardCharsets.UTF_8), "closeType=HANDLED",
        "startAt=" + URLEncoder.encode(OffsetDateTime.now().minusHours(6).toString(), StandardCharsets.UTF_8))) {
      int total = duty.call("GET", "/events?" + q, null).data().get("total").asInt();
      JsonNode c = duty.call("GET", "/events/counts?" + q, null).data();
      assertThat(c.get("total").asInt()).as(q).isEqualTo(total).isPositive();
    }
    assertThat(duty.call("GET", "/events/counts?scope=OPEN", null).data().at("/byStatus/PENDING_ANALYSIS").asInt()).isEqualTo(25);
    assertThat(duty.call("GET", "/events?status=XX", null).code()).isEqualTo(40001);
  }

  @Test
  void 推送只发给能看的人() throws Exception {
    Socket mine = new Socket();
    Socket others = new Socket();
    mine.open(worker, "[\"event\",\"notification\"]");
    others.open(new Client().login("other", PASSWORD), "[\"event\",\"notification\"]");
    mine.next();
    others.next();
    dispatched();
    List<String> got = new ArrayList<>();
    for (String m; (m = mine.next()) != null;) got.add(m);
    assertThat(got).anyMatch(m -> m.contains("新工单")).anyMatch(m -> m.contains("PENDING_ACCEPT"))
        .noneMatch(m -> m.contains("PENDING_ANALYSIS"));
    assertThat(others.got).isEmpty();
  }
}
