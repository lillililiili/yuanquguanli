package com.hengyuan.park.m05work;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.json.JsonConfig;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

/** 值班调度管工单：查、建、改派、关闭、保养计划。现场那几步见 EventApiTest。 */
class WorkOrderApiTest extends ApiTestBase {
  @Autowired MaintenanceService plans;
  long device;
  Client duty;
  Client worker;

  @BeforeEach
  void prepare() throws Exception {
    clean();
    long building = db.queryForObject("INSERT INTO buildings (code, name, floor_count) VALUES ('T5','测试楼',1) RETURNING id", Long.class);
    long floor = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?, 1, '1F') RETURNING id", Long.class, building);
    device = db.queryForObject("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id) "
        + "SELECT 'T5-FAN-001', '新风机', 'HVAC', id, ?, ? FROM subsystems WHERE code = 'BA' RETURNING id", Long.class, building, floor);
    addUser("duty", "DISPATCHER");
    addUser("worker", "MAINTAINER");
    addUser("other", "MAINTAINER");
    duty = new Client().login("duty", PASSWORD);
    worker = new Client().login("worker", PASSWORD);
  }

  @AfterEach
  void clean() {
    for (String t : List.of("work_order_logs", "work_orders", "maintenance_plans", "notifications", "event_linkages", "event_timelines",
        "event_analyses", "alarm_signals", "events")) db.update("DELETE FROM " + t);
    db.update("DELETE FROM devices WHERE asset_no = 'T5-FAN-001'");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code = 'T5')");
    db.update("DELETE FROM buildings WHERE code = 'T5'");
  }

  long user(String name) {
    return db.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, name);
  }

  JsonNode ok(Reply r) {
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  Reply create(Map<String, Object> more, String key) throws Exception {
    Map<String, Object> b = new HashMap<>(Map.of("type", "INSPECTION", "title", "新风机巡检", "content", "看皮带和滤网",
        "deviceId", String.valueOf(device), "assigneeId", user("worker")));
    b.putAll(more);
    return duty.call("POST", "/work-orders", b, "Idempotency-Key", key);
  }

  JsonNode order() throws Exception {
    return ok(create(Map.of(), key()));
  }

  Reply act(Client c, JsonNode o, String action, Map<String, Object> body) throws Exception {
    Map<String, Object> b = new HashMap<>(body);
    b.putIfAbsent("version", o.get("version").asInt());
    return c.call("POST", "/work-orders/" + o.get("id").asString() + "/" + action, b, "Idempotency-Key", key());
  }

  JsonNode get(Client c, String path) throws Exception {
    return ok(c.call("GET", path, null));
  }

  // ———— 工单 ————

  @Test
  void 新建后现场做完_直接完成并算用时() throws Exception {
    assertThat(get(worker, "/work-orders/mine/counts").toString()).isEqualTo("{\"todayCount\":0,\"openCount\":0,\"doneToday\":0}");
    JsonNode o = order();
    assertThat(get(worker, "/work-orders/mine/counts").toString()).isEqualTo("{\"todayCount\":1,\"openCount\":1,\"doneToday\":0}");
    assertThat(o.get("orderNo").asString()).matches("WO-\\d{8}-001");
    assertThat(o.get("location").asString()).isEqualTo("测试楼 1F");
    assertThat(o.get("allowedActions").toString()).isEqualTo("[\"REASSIGN\",\"CLOSE\"]");
    o = ok(act(worker, o, "accept", Map.of()));
    o = ok(act(worker, o, "arrive", Map.of()));
    db.update("UPDATE work_orders SET created_at = created_at - interval '30 minutes'");
    o = ok(act(worker, o, "submit", Map.of("result", "换了皮带")));
    assertThat(o.get("statusText").asString()).isEqualTo("已完成");
    assertThat(o.get("durationMinutes").asInt()).isEqualTo(30);
    assertThat(get(worker, "/work-orders/mine?open=true").get("total").asInt()).isZero();
    assertThat(get(worker, "/work-orders/mine?open=false").get("total").asInt()).isEqualTo(1);
    assertThat(get(worker, "/work-orders/mine/counts").toString()).isEqualTo("{\"todayCount\":1,\"openCount\":0,\"doneToday\":1}");
    JsonNode c = get(duty, "/work-orders/counts");
    assertThat(c.get("avgMinutes").asDouble()).isBetween(30.0, 31.0);
    assertThat(act(duty, o, "close", Map.of("reason", "不用做")).code()).isEqualTo(40902);
  }

  @Test
  void 填错_重复提交_没权限() throws Exception {
    assertThat(create(Map.of("title", " "), key()).data().at("/fieldErrors/title").asString()).isEqualTo("请填工单名称");
    assertThat(create(Map.of("type", "EVENT"), key()).data().at("/fieldErrors/type").asString()).contains("事件里派单");
    assertThat(create(Map.of("assigneeId", user("duty")), key()).data().at("/fieldErrors/assigneeId").asString()).contains("只能派给");
    assertThat(create(Map.of("deviceId", 999999999), key()).data().at("/fieldErrors/deviceId").asString()).isEqualTo("没有这台设备");
    String key = key();
    assertThat(ok(create(Map.of(), key)).get("id")).isEqualTo(ok(create(Map.of(), key)).get("id"));
    assertThat(db.queryForObject("SELECT count(*) FROM work_orders", Integer.class)).isEqualTo(1);
    assertThat(worker.call("POST", "/work-orders", Map.of(), "Idempotency-Key", key()).code()).isEqualTo(40301);
  }

  @Test
  void 只选位置不选设备_位置也要留下() throws Exception {
    Long building = db.queryForObject("SELECT id FROM buildings WHERE code = 'T5'", Long.class);
    Long floor = db.queryForObject("SELECT id FROM floors WHERE building_id = ?", Long.class, building);
    Map<String, Object> b = new HashMap<>(Map.of("type", "INSPECTION", "title", "查漏水", "assigneeId", user("worker"), "buildingId", building));
    JsonNode o = ok(duty.call("POST", "/work-orders", b, "Idempotency-Key", key()));
    assertThat(o.get("location").asString()).isEqualTo("测试楼");
    assertThat(o.get("deviceName").isNull()).isTrue();
    b.put("floorId", floor);
    assertThat(ok(duty.call("POST", "/work-orders", b, "Idempotency-Key", key())).get("location").asString()).isEqualTo("测试楼 1F");
    b.put("roomId", 999999999);
    assertThat(duty.call("POST", "/work-orders", b, "Idempotency-Key", key()).data().at("/fieldErrors/buildingId").asString()).contains("对不上");
    b = new HashMap<>(Map.of("type", "INSPECTION", "title", "查路灯", "assigneeId", user("worker"), "outdoorPlace", "停车场"));
    assertThat(ok(duty.call("POST", "/work-orders", b, "Idempotency-Key", key())).get("location").asString()).isEqualTo("停车场");
  }

  @Test
  void 改派和关闭都告诉原负责人() throws Exception {
    JsonNode o = order();
    o = ok(act(duty, o, "reassign", Map.of("assigneeId", user("other"), "reason", "张三请假")));
    JsonNode n = get(worker, "/notifications?unread=true").at("/items/0");
    assertThat(n.get("title").asString()).startsWith("已改派，不用处理了：新风机巡检");
    assertThat(n.get("content").asString()).contains("测试other").contains("张三请假");
    ok(act(duty, o, "close", Map.of("reason", "重复派了")));
    n = get(new Client().login("other", PASSWORD), "/notifications?unread=true").at("/items/0");
    assertThat(n.get("title").asString()).isEqualTo("已关闭，不用处理了：新风机巡检");
    assertThat(n.get("content").asString()).contains("重复派了");
  }

  @Test
  void 改派只在待接单时_原负责人看不到了() throws Exception {
    JsonNode o = order();
    assertThat(act(duty, o, "reassign", Map.of("assigneeId", user("worker"), "reason", "换人")).data().at("/fieldErrors/assigneeId").asString()).startsWith("已经是");
    assertThat(act(duty, o, "reassign", Map.of("assigneeId", user("other"), "reason", "")).data().at("/fieldErrors/reason").asString()).isEqualTo("请填改派原因");
    JsonNode next = ok(act(duty, o, "reassign", Map.of("assigneeId", user("other"), "reason", "休假")));
    assertThat(next.at("/logs/1/content").asString()).endsWith("。休假");
    assertThat(act(duty, o, "reassign", Map.of("assigneeId", user("worker"), "reason", "旧页面")).code()).isEqualTo(40901);
    assertThat(worker.call("GET", "/work-orders/" + o.get("id").asString(), null).code()).isEqualTo(40401);
    Client other = new Client().login("other", PASSWORD);
    next = ok(act(other, next, "accept", Map.of()));
    assertThat(act(duty, next, "reassign", Map.of("assigneeId", user("worker"), "reason", "晚了")).code()).isEqualTo(40902);
    assertThat(db.queryForObject("SELECT count(*) FROM notifications WHERE receiver_id = ?", Integer.class, user("other"))).isEqualTo(1);
  }

  @Test
  void 事件工单改派时事件跟着变_不能在这关() throws Exception {
    JsonNode e = ok(duty.call("POST", "/events", Map.of("title", "新风机停机", "category", "DEVICE", "level", "NORMAL",
        "deviceId", String.valueOf(device)), "Idempotency-Key", key()));
    assertThat(get(duty, "/events?scope=OPEN&deviceId=" + device).get("total").asInt()).isEqualTo(1);
    assertThat(get(duty, "/events?deviceId=1").get("total").asInt()).isZero();
    String path = "/events/" + e.get("id").asString();
    e = ok(duty.call("POST", path + "/analysis", Map.of("riskLevel", "LOW", "summary", "停机", "version", e.get("version").asInt()), "Idempotency-Key", key()));
    e = ok(duty.call("POST", path + "/notify", Map.of("receiverIds", List.of(user("worker")), "channels", List.of("IN_APP"),
        "version", e.get("version").asInt()), "Idempotency-Key", key()));
    e = ok(duty.call("POST", path + "/dispatch", Map.of("assigneeId", user("worker"), "version", e.get("version").asInt()), "Idempotency-Key", key()));
    JsonNode o = get(duty, "/work-orders/" + e.get("workOrderId").asString());
    assertThat(o.get("allowedActions").toString()).isEqualTo("[\"REASSIGN\"]");
    assertThat(act(duty, o, "close", Map.of("reason", "误报")).message()).contains("事件里归档");
    ok(act(duty, o, "reassign", Map.of("assigneeId", user("other"), "reason", "离得近")));
    assertThat(db.queryForObject("SELECT assignee_id FROM events WHERE id = ?::bigint", Long.class, e.get("id").asString())).isEqualTo(user("other"));
  }

  @Test
  void 事件工单交了结果显示待复核_统计还算处理中_退回后变回来() throws Exception {
    JsonNode e = ok(duty.call("POST", "/events", Map.of("title", "新风机停机", "category", "DEVICE", "level", "NORMAL",
        "deviceId", String.valueOf(device)), "Idempotency-Key", key()));
    String path = "/events/" + e.get("id").asString();
    e = ok(duty.call("POST", path + "/analysis", Map.of("riskLevel", "LOW", "summary", "停机", "version", e.get("version").asInt()), "Idempotency-Key", key()));
    e = ok(duty.call("POST", path + "/notify", Map.of("receiverIds", List.of(user("worker")), "channels", List.of("IN_APP"),
        "version", e.get("version").asInt()), "Idempotency-Key", key()));
    e = ok(duty.call("POST", path + "/dispatch", Map.of("assigneeId", user("worker"), "version", e.get("version").asInt()), "Idempotency-Key", key()));
    JsonNode o = get(worker, "/work-orders/" + e.get("workOrderId").asString());
    o = ok(act(worker, o, "accept", Map.of()));
    o = ok(act(worker, o, "arrive", Map.of()));
    assertThat(o.get("statusText").asString()).isEqualTo("处理中");
    o = ok(act(worker, o, "submit", Map.of("result", "换了皮带")));
    assertThat(o.get("status").asString()).isEqualTo("PROCESSING");
    assertThat(o.get("statusText").asString()).isEqualTo("待复核");
    assertThat(get(worker, "/work-orders/mine?open=true").at("/items/0/statusText").asString()).isEqualTo("待复核");
    assertThat(get(worker, "/work-orders/mine?open=true").at("/items/0/levelText").asString()).isEqualTo("一般");
    assertThat(o.get("levelText").asString()).isEqualTo("一般");
    assertThat(get(duty, "/work-orders?status=PROCESSING").at("/items/0/statusText").asString()).isEqualTo("待复核");
    assertThat(get(duty, "/work-orders/counts").at("/byStatus/PROCESSING").asInt()).isEqualTo(1);
    e = get(duty, path);
    ok(duty.call("POST", path + "/review", Map.of("passed", false, "comment", "还在响", "version", e.get("version").asInt()), "Idempotency-Key", key()));
    assertThat(get(worker, "/work-orders/" + o.get("id").asString()).get("statusText").asString()).isEqualTo("处理中");
  }

  @Test
  void 关闭要填原因_不算平均用时() throws Exception {
    JsonNode o = order();
    assertThat(act(duty, o, "close", Map.of("reason", " ")).code()).isEqualTo(40001);
    o = ok(act(duty, o, "close", Map.of("reason", "设备已拆")));
    assertThat(o.get("closeReason").asString()).isEqualTo("设备已拆");
    assertThat(o.get("durationMinutes").isNull()).isTrue();
    JsonNode c = get(duty, "/work-orders/counts");
    assertThat(c.at("/byStatus/CLOSED").asInt()).isEqualTo(1);
    assertThat(c.get("avgMinutes").isNull()).isTrue();
  }

  @Test
  void 列表_统计_人员_导出对得上() throws Exception {
    order();
    ok(create(Map.of("title", "滤网更换", "type", "PREDICTIVE", "assigneeId", user("other")), key()));
    assertThat(get(duty, "/work-orders?keyword=T5-FAN").get("total").asInt()).isEqualTo(2);
    assertThat(get(duty, "/work-orders?type=PREDICTIVE").at("/items/0/title").asString()).isEqualTo("滤网更换");
    assertThat(get(duty, "/work-orders?assigneeId=" + user("worker")).get("total").asInt()).isEqualTo(1);
    assertThat(get(duty, "/work-orders/counts?type=PREDICTIVE").at("/byStatus/PENDING_ACCEPT").asInt()).isEqualTo(1);
    JsonNode team = get(duty, "/work-orders/team");
    assertThat(IntStream.range(0, team.size()).mapToObj(team::get).filter(p -> p.get("id").asString().equals("" + user("worker")))
        .findFirst().orElseThrow().get("openCount").asInt()).isEqualTo(1);
    // 只能看自己的人：列表、统计都只有自己的
    Reply mine = worker.call("GET", "/work-orders", null);
    if (mine.code() == 0) assertThat(mine.data().get("total").asInt()).isEqualTo(1);
    assertThat(duty.raw("GET", "/work-orders/export", null).headers().firstValue("Content-Type").orElse("")).contains("spreadsheet");
  }

  // ———— 保养计划 ————

  Map<String, Object> plan(LocalDate due) {
    return new HashMap<>(Map.of("name", "季度保养", "deviceId", String.valueOf(device), "content", "清洗滤网", "cycleDays", 90,
        "nextDueOn", due.toString(), "defaultAssigneeId", user("worker"), "enabled", true));
  }

  Reply savePlan(Map<String, Object> body) throws Exception {
    return duty.call("POST", "/maintenance-plans", body, "Idempotency-Key", key());
  }

  int planOrders() {
    return db.queryForObject("SELECT count(*) FROM work_orders WHERE type = 'PLANNED'", Integer.class);
  }

  @Test
  void 保养计划到期生成一张工单_漏掉几期只补一张() throws Exception {
    LocalDate today = LocalDate.now(JsonConfig.BEIJING);
    JsonNode p = ok(savePlan(plan(today.plusDays(1))));
    assertThat(p.get("defaultAssigneeName").isNull()).isFalse();
    plans.generateDue();
    assertThat(planOrders()).isZero();
    db.update("UPDATE maintenance_plans SET next_due_on = ?", today.minusDays(200));
    CompletableFuture.allOf(CompletableFuture.runAsync(plans::generateDue), CompletableFuture.runAsync(plans::generateDue)).join();
    assertThat(planOrders()).isEqualTo(1);
    assertThat(db.queryForObject("SELECT next_due_on FROM maintenance_plans", LocalDate.class)).isEqualTo(today.plusDays(70));
    JsonNode o = get(worker, "/work-orders/mine").at("/items/0");
    assertThat(o.get("title").asString()).isEqualTo("季度保养");
    assertThat(o.get("typeText").asString()).isEqualTo("计划保养");
    String last = "SELECT count(*) FROM v_device_maintenance WHERE device_id = ? AND last_maintained_at IS NOT NULL";
    assertThat(db.queryForObject(last, Integer.class, device)).isZero();
    o = ok(act(worker, o, "accept", Map.of()));
    o = ok(act(worker, o, "arrive", Map.of()));
    ok(act(worker, o, "submit", Map.of("result", "滤网洗了")));
    assertThat(db.queryForObject(last, Integer.class, device)).isEqualTo(1);
  }

  @Test
  void 今天到期保存就派_停用的不派_人停用了提醒值班() throws Exception {
    LocalDate today = LocalDate.now(JsonConfig.BEIJING);
    Map<String, Object> off = plan(today);
    off.put("enabled", false);
    JsonNode p = ok(savePlan(off));
    assertThat(planOrders()).isZero();
    db.update("UPDATE users SET status = 'DISABLED' WHERE username = 'worker'");
    db.update("UPDATE maintenance_plans SET enabled = true");
    plans.generateDue();
    plans.generateDue();
    assertThat(planOrders()).isZero();
    assertThat(db.queryForObject("SELECT count(*) FROM notifications WHERE biz_type = 'maintenance_plan' AND receiver_id = ?", Integer.class, user("duty"))).isEqualTo(1);
    Map<String, Object> fixed = plan(today);
    fixed.put("defaultAssigneeId", user("other"));
    p = ok(duty.call("PUT", "/maintenance-plans/" + p.get("id").asString(), fixed));
    assertThat(p.get("nextDueOn").asString()).isEqualTo(today.plusDays(90).toString());
    assertThat(p.get("dispatchedOrderNo").asString()).isEqualTo(db.queryForObject("SELECT order_no FROM work_orders", String.class));
    assertThat(planOrders()).isEqualTo(1);
    fixed.put("nextDueOn", today.plusDays(1).toString());
    p = ok(duty.call("PUT", "/maintenance-plans/" + p.get("id").asString(), fixed));
    assertThat(p.get("dispatchedOrderNo").isNull()).isTrue();
  }

  @Test
  void 计划填错_重名_删除_没权限() throws Exception {
    LocalDate later = LocalDate.now(JsonConfig.BEIJING).plusDays(5);
    Map<String, Object> bad = plan(later);
    bad.put("cycleDays", 0);
    assertThat(savePlan(bad).data().at("/fieldErrors/cycleDays").asString()).isEqualTo("周期至少 1 天");
    bad = plan(later);
    bad.put("defaultAssigneeId", user("duty"));
    assertThat(savePlan(bad).data().at("/fieldErrors/defaultAssigneeId").asString()).contains("只能派给");
    JsonNode p = ok(savePlan(plan(later)));
    assertThat(savePlan(plan(later)).data().at("/fieldErrors/name").asString()).isEqualTo("这台设备已有同名计划");
    assertThat(worker.call("DELETE", "/maintenance-plans/" + p.get("id").asString(), null).code()).isEqualTo(40301);
    ok(duty.call("DELETE", "/maintenance-plans/" + p.get("id").asString(), null));
    assertThat(get(duty, "/maintenance-plans").get("total").asInt()).isZero();
    ok(savePlan(plan(later))); // 删掉后可以再建同名的
  }
}
