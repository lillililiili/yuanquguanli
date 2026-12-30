package com.hengyuan.park.m07power;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.contract.CommandFinished;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.common.json.JsonConfig;
import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.JsonNode;

/** M07 供配电。 */
class PowerTest extends ApiTestBase {
  @Autowired ApplicationEventPublisher events;
  @Autowired StoragePlanService plans;
  @Autowired PowerFacts facts;
  @MockitoBean DeviceControl devices;

  final Map<String, Long> node = new HashMap<>();
  final Map<String, Long> point = new HashMap<>();
  /** 测点编号随便给，只要不重复。 */
  long nextPoint = 900_000;

  @BeforeEach
  void park() {
    clean();
    addUser("dispatcher", "DISPATCHER");
    addUser("leader", "PARK_LEADER");
    node("AH1", "BREAKER", "SWITCH");
    node("M1", "METER", "POWER_KW", "POWER_FACTOR", "VOLTAGE_KV", "FREQUENCY_HZ", "THDU_PCT", "UNBALANCE_PCT");
    node("M2", "METER", "POWER_KW", "POWER_FACTOR");
    node("TR1", "TRANSFORMER", "APPARENT_KVA", "OIL_TEMP_C");
    node("PV1", "PV", "POWER_KW", "TODAY_KWH");
    node("ES1", "STORAGE", "POWER_KW", "SOC_PCT", "AVAILABLE_KWH");
    node("Q9", "BREAKER");
    db.update("UPDATE power_nodes SET device_id = 77, rated_capacity_kva = 500 WHERE code = 'ES1'");
    db.update("INSERT INTO power_links (from_node_id, to_node_id) VALUES (?, ?)", node.get("AH1"), node.get("M1"));
    when(devices.send(any())).thenReturn("CMD-1");
  }

  @AfterEach
  void clean() {
    for (String t : List.of("storage_plans", "transformer_hourly", "power_quality_records", "power_minutely",
        "power_point_maps", "power_links", "power_nodes")) db.update("DELETE FROM " + t);
  }

  void node(String code, String type, String... metrics) {
    long id = db.queryForObject("INSERT INTO power_nodes (code, name, type, pos_x, pos_y) VALUES (?, ?, ?, 1, 1) RETURNING id",
        Long.class, code, code, type);
    node.put(code, id);
    for (String m : metrics) {
      point.put(code + "." + m, ++nextPoint);
      db.update("INSERT INTO power_point_maps (node_id, metric, point_id) VALUES (?, ?, ?)", id, m, nextPoint);
    }
  }

  Reading r(String key, String value, OffsetDateTime at) {
    return r(key, value, "GOOD", at, false);
  }

  Reading r(String key, String value, String quality, OffsetDateTime at, boolean backfilled) {
    return new Reading(point.get(key), 1, key, value == null ? null : new BigDecimal(value), null, quality, at, backfilled);
  }

  void send(Reading... all) {
    events.publishEvent(new ReadingsReceived(List.of(all)));
  }

  void sendAll(OffsetDateTime at, String grid1, String grid2, String pv, String storage) {
    send(r("M1.POWER_KW", grid1, at), r("M2.POWER_KW", grid2, at), r("PV1.POWER_KW", pv, at), r("ES1.POWER_KW", storage, at));
  }

  Client as(String name) throws Exception {
    return new Client().login(name, PASSWORD);
  }

  static OffsetDateTime now() {
    return OffsetDateTime.now().truncatedTo(ChronoUnit.SECONDS);
  }

  JsonNode get(String path) throws Exception {
    Reply r = as("leader").call("GET", path, null);
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  static String enc(OffsetDateTime t) {
    return URLEncoder.encode(t.toString(), StandardCharsets.UTF_8);
  }

  JsonNode realtime(String code) throws Exception {
    for (JsonNode n : get("/power/realtime").get("items")) {
      if (n.get("nodeId").asString().equals(node.get(code).toString())) return n;
    }
    throw new AssertionError("没有 " + code);
  }

  // ———— 实时和汇总 ————

  @Test
  void 负荷等于关口加光伏加放电_少一个数就不算() throws Exception {
    sendAll(now(), "300", "100.5", "50", "-20");
    JsonNode s = get("/power/summary");
    assertThat(s.get("loadKw").decimalValue()).isEqualByComparingTo("430.5");
    assertThat(s.get("gridKw").decimalValue()).isEqualByComparingTo("400.5");
    assertThat(s.get("storageModeText").asString()).isEqualTo("充电");
    assertThat(s.get("qualityText").asString()).isEqualTo("正常");
    assertThat(s.get("pvTodayKwh").isNull()).isTrue();

    send(r("PV1.POWER_KW", null, "MISSING", now().plusSeconds(1), false));
    s = get("/power/summary");
    assertThat(s.get("loadKw").isNull()).isTrue();
    assertThat(s.get("pvKw").isNull()).isTrue();
    assertThat(s.get("gridKw").decimalValue()).isEqualByComparingTo("400.5");
    assertThat(s.get("quality").asString()).isEqualTo("MISSING");
  }

  @Test
  void 没有储能的园区照样能算负荷() throws Exception {
    db.update("DELETE FROM power_point_maps WHERE node_id = ?", node.get("ES1"));
    db.update("DELETE FROM power_nodes WHERE code = 'ES1'");
    OffsetDateTime t = now();
    send(r("M1.POWER_KW", "10", t), r("M2.POWER_KW", "20", t), r("PV1.POWER_KW", "5", t));
    assertThat(get("/power/summary").get("loadKw").decimalValue()).isEqualByComparingTo("35");
    assertThat(db.queryForObject("SELECT load_kw FROM power_minutely", BigDecimal.class)).isEqualByComparingTo("35");
  }

  @Test
  void 功率因数按总有功除总视在() throws Exception {
    OffsetDateTime t = now();
    send(r("M1.POWER_KW", "90", t), r("M1.POWER_FACTOR", "0.9", t), r("M2.POWER_KW", "300", t), r("M2.POWER_FACTOR", "1", t));
    assertThat(get("/power/summary").get("powerFactor").decimalValue()).isEqualByComparingTo("0.9750");
  }

  @Test
  void 超过五分钟的旧数不当实时值_补传的不改实时值() throws Exception {
    send(r("M1.POWER_KW", "300", now().minusMinutes(6)));
    JsonNode m = realtime("M1");
    assertThat(m.get("powerKw").isNull()).isTrue();
    assertThat(m.get("missingReason").asString()).isEqualTo("超过 5 分钟没有新读数");
    assertThat(m.get("collectedAt").asString()).endsWith("+08:00");

    send(r("M1.POWER_KW", "310", now()));
    send(r("M1.POWER_KW", "999", "GOOD", now().plusSeconds(1), true));
    send(r("M1.POWER_KW", "111", now().minusMinutes(1)));
    assertThat(realtime("M1").get("powerKw").decimalValue()).isEqualByComparingTo("310");
    assertThat(realtime("Q9").get("missingReason").asString()).isEqualTo("还没接测点");
    assertThat(realtime("Q9").get("switchStateText").asString()).isEqualTo("未知");
  }

  @Test
  void 开关位置认数字也认文字() throws Exception {
    send(r("AH1.SWITCH", "1", now()));
    assertThat(realtime("AH1").get("switchStateText").asString()).isEqualTo("合闸");
    send(new Reading(point.get("AH1.SWITCH"), 1, "x", null, "OPEN", "GOOD", now().plusSeconds(1), false));
    assertThat(realtime("AH1").get("switchState").asString()).isEqualTo("OPEN");
    send(r("AH1.SWITCH", null, "MISSING", now().plusSeconds(2), false));
    assertThat(realtime("AH1").get("switchState").asString()).isEqualTo("UNKNOWN");
  }

  @Test
  void 离谱的读数当缺测_不影响同一批别的数() throws Exception {
    OffsetDateTime t = now();
    send(r("M1.POWER_FACTOR", "96", t), r("M1.POWER_KW", "300", t), r("M2.POWER_KW", "7", now().plusHours(3)));
    JsonNode m = realtime("M1");
    assertThat(m.get("powerKw").decimalValue()).isEqualByComparingTo("300");
    assertThat(m.get("missingReason").asString()).isNotBlank();
    assertThat(realtime("M2").get("collectedAt").isNull()).isTrue();
  }

  @Test
  void 容量没填负载率是空的_填了按视在功率算() throws Exception {
    send(r("TR1.APPARENT_KVA", "500", now()), r("TR1.OIL_TEMP_C", "65.4", now()));
    assertThat(realtime("TR1").get("loadRatePct").isNull()).isTrue();
    assertThat(realtime("TR1").get("oilTempC").decimalValue()).isEqualByComparingTo("65.4");
    db.update("UPDATE power_nodes SET rated_capacity_kva = 1250 WHERE code = 'TR1'");
    assertThat(realtime("TR1").get("loadRatePct").decimalValue()).isEqualByComparingTo("40");
  }

  // ———— 曲线、小时表、电能质量 ————

  @Test
  void 同一分钟分几批到_合成一行_断开的地方是空的() throws Exception {
    OffsetDateTime day = OffsetDateTime.now(JsonConfig.BEIJING).minusDays(1).truncatedTo(ChronoUnit.DAYS);
    OffsetDateTime t = day.plusHours(8);
    send(r("M1.POWER_KW", "100", t.plusSeconds(3)), r("PV1.POWER_KW", "10", t.plusSeconds(5)));
    assertThat(db.queryForObject("SELECT load_kw FROM power_minutely", BigDecimal.class)).isNull();
    send(r("M2.POWER_KW", "200", t.plusSeconds(40)), r("ES1.POWER_KW", "0", t.plusSeconds(41)), r("ES1.SOC_PCT", "68.6", t));
    assertThat(db.queryForMap("SELECT load_kw, soc_pct, quality FROM power_minutely"))
        .containsEntry("load_kw", new BigDecimal("310.000")).containsEntry("soc_pct", new BigDecimal("68.60"))
        .containsEntry("quality", "GOOD");
    sendAll(t.plusMinutes(1), "110", "200", "10", "0");

    JsonNode c = get("/power/curve?date=" + day.toLocalDate());
    assertThat(c.get("items").size()).isEqualTo(288);
    JsonNode at8 = c.get("items").get(96);
    assertThat(at8.get("time").asString()).isEqualTo(day.toLocalDate() + "T08:00:00+08:00");
    assertThat(at8.get("loadKw").decimalValue()).isEqualByComparingTo("315");
    assertThat(c.get("items").get(97).get("loadKw").isNull()).isTrue();
    assertThat(c.get("items").get(97).get("qualityText").asString()).isEqualTo("缺测");
    assertThat(get("/power/curve?date=2999-01-01").get("items").size()).isZero();
  }

  @Test
  void 变压器小时表_改容量后旧记录不变() throws Exception {
    OffsetDateTime hour = OffsetDateTime.now().minusHours(3).truncatedTo(ChronoUnit.HOURS);
    db.update("UPDATE power_nodes SET rated_capacity_kva = 1000 WHERE code = 'TR1'");
    send(r("TR1.APPARENT_KVA", "400", hour.plusMinutes(1)), r("TR1.APPARENT_KVA", "600", hour.plusMinutes(2)),
        r("TR1.OIL_TEMP_C", "70", hour.plusMinutes(2)));
    db.update("UPDATE power_nodes SET rated_capacity_kva = 500 WHERE code = 'TR1'");
    send(r("TR1.APPARENT_KVA", "800", "GOOD", hour.plusMinutes(3), true));
    JsonNode h = get("/power/transformers/" + node.get("TR1") + "/hourly").get("items").get(0);
    assertThat(h.get("avgKva").decimalValue()).isEqualByComparingTo("600");
    assertThat(h.get("maxLoadRatePct").decimalValue()).isEqualByComparingTo("80");
    assertThat(h.get("maxOilTempC").decimalValue()).isEqualByComparingTo("70");
    Client c = boss();
    assertThat(c.call("GET", "/power/transformers/" + node.get("M1") + "/hourly", null).code()).isEqualTo(40401);
    assertThat(c.call("GET", "/power/transformers/" + node.get("TR1") + "/hourly?startAt=" + enc(now().minusDays(40)), null)
        .message()).contains("31 天");
  }

  @Test
  void 电能质量十分钟一条_少一项标缺测() throws Exception {
    OffsetDateTime at = OffsetDateTime.now().minusHours(1).truncatedTo(ChronoUnit.HOURS);
    send(r("M1.VOLTAGE_KV", "10.2", at), r("M1.VOLTAGE_KV", "10.4", at.plusMinutes(9)), r("M1.FREQUENCY_HZ", "50.02", at),
        r("M1.POWER_FACTOR", "0.96", at), r("M1.THDU_PCT", "1.95", at), r("M1.UNBALANCE_PCT", "1.7", at),
        r("M1.VOLTAGE_KV", "10.1", at.plusMinutes(10)));
    JsonNode q = get("/power/quality?nodeId=" + node.get("M1") + "&startAt=" + enc(at.minusHours(1)));
    assertThat(q.get("items").size()).isEqualTo(2);
    assertThat(q.get("items").get(0).get("voltageKv").decimalValue()).isEqualByComparingTo("10.3");
    assertThat(q.get("items").get(0).get("quality").asString()).isEqualTo("GOOD");
    assertThat(q.get("latest").get("frequencyHz").isNull()).isTrue();
    assertThat(q.get("latest").get("quality").asString()).isEqualTo("MISSING");
  }

  @Test
  void 正在超限的量标出来_恢复就不标() throws Exception {
    send(r("TR1.OIL_TEMP_C", "97", now()));
    assertThat(realtime("TR1").get("alarmMetrics").size()).isZero();
    long rule = db.queryForObject("INSERT INTO event_rules (name, category, level, condition, duration_seconds, enabled) "
        + "VALUES ('油温高', 'DEVICE', 'IMPORTANT', '{}', 0, true) RETURNING id", Long.class);
    try {
      db.update("INSERT INTO alarm_signals (source, source_signal_no, rule_id, content, occurred_at, received_at) "
          + "VALUES ('M04', ?, ?, '油温高', now(), now())", "R" + rule + "-P" + point.get("TR1.OIL_TEMP_C") + "-1", rule);
      assertThat(realtime("TR1").at("/alarmMetrics/0").asString()).isEqualTo("OIL_TEMP_C");
      db.update("UPDATE alarm_signals SET recovered_at = now() WHERE rule_id = ?", rule);
      assertThat(realtime("TR1").get("alarmMetrics").size()).isZero();
    } finally {
      db.update("DELETE FROM alarm_signals WHERE rule_id = ?", rule);
      db.update("DELETE FROM event_rules WHERE id = ?", rule);
    }
  }

  @Test
  void 接线图和权限() throws Exception {
    JsonNode t = get("/power/topology");
    assertThat(t.get("nodes").size()).isEqualTo(7);
    assertThat(t.get("nodes").get(0).get("typeText").asString()).isNotBlank();
    assertThat(t.at("/links/0/fromNodeId").asString()).isEqualTo(node.get("AH1").toString());

    Client guard = as("guard");
    for (String p : List.of("/summary", "/topology", "/realtime", "/curve", "/storage-plans",
        "/quality?nodeId=1", "/transformers/1/hourly")) {
      assertThat(guard.call("GET", "/power" + p, null).code()).as(p).isEqualTo(40301);
    }
    Client viewer = as("viewer"); // 只有综合态势，能看汇总
    assertThat(viewer.call("GET", "/power/summary", null).code()).isZero();
    assertThat(viewer.call("GET", "/power/realtime", null).code()).isEqualTo(40301);
    assertThat(post(as("leader"), "", plan(1, 2, "DISCHARGE")).code()).isEqualTo(40301);
  }

  // ———— 充放电计划 ————

  Map<String, Object> plan(int fromHour, int toHour, String mode) {
    Map<String, Object> m = new HashMap<>();
    m.put("nodeId", node.get("ES1"));
    m.put("mode", mode);
    m.put("powerKw", 200);
    m.put("startAt", now().plusHours(fromHour).toString());
    m.put("endAt", now().plusHours(toHour).toString());
    m.put("minSocPct", 20);
    m.put("maxSocPct", 90);
    return m;
  }

  Reply post(Client c, String path, Object body) throws Exception {
    return c.call("POST", "/power/storage-plans" + path, body, "Idempotency-Key", key());
  }

  Client dispatcher() throws Exception {
    return as("dispatcher");
  }

  /** 建好并下发一个 1 小时后开始、2 小时后结束的放电计划，返回 id。 */
  long sent(Client c) throws Exception {
    String id = post(c, "", plan(1, 2, "DISCHARGE")).data().get("id").asString();
    Reply r = post(c, "/" + id + "/confirm", Map.of());
    assertThat(r.data().get("statusText").asString()).as(r.toString()).isEqualTo("已下发");
    return Long.parseLong(id);
  }

  Map<String, Object> row(long id) {
    return db.queryForMap("SELECT * FROM storage_plans WHERE id = ?", id);
  }

  void answer(long id, String no, boolean ok, String why) {
    events.publishEvent(new CommandFinished(no, "STORAGE_PLAN", id, ok, why));
  }

  @Test
  void 编制_查询_时段重叠和填错都拦住() throws Exception {
    Client c = dispatcher();
    JsonNode p = post(c, "", plan(1, 2, "DISCHARGE")).data();
    assertThat(p.get("planNo").asString()).matches("SP-\\d{8}-001");
    assertThat(p.get("statusText").asString()).isEqualTo("待下发");
    assertThat(p.get("createdByName").asString()).isEqualTo("测试dispatcher");
    verify(devices, never()).send(any());

    Reply again = post(c, "", plan(1, 3, "CHARGE"));
    assertThat(again.data().at("/fieldErrors/startAt").asString()).contains(p.get("planNo").asString()).contains("重叠");
    assertThat(post(c, "", plan(2, 3, "CHARGE")).data().get("planNo").asString()).endsWith("-002");
    assertThat(post(c, "", plan(-1, 3, "CHARGE")).data().at("/fieldErrors/startAt").asString()).contains("晚于现在");
    assertThat(post(c, "", plan(5, 4, "CHARGE")).data().at("/fieldErrors/endAt").asString()).isNotBlank();
    assertThat(post(c, "", plan(5, 6, "IDLE")).data().at("/fieldErrors/mode").asString()).isNotBlank();
    assertThat(post(c, "", plan(5, 6, "乱写")).code()).isEqualTo(40001);
    Map<String, Object> bad = plan(5, 6, "CHARGE");
    bad.put("powerKw", 0);
    bad.put("maxSocPct", 101);
    assertThat(post(c, "", bad).data().get("fieldErrors").size()).isEqualTo(2);
    db.update("UPDATE power_nodes SET rated_capacity_kva = 150 WHERE code = 'ES1'");
    assertThat(post(c, "", plan(5, 6, "CHARGE")).data().at("/fieldErrors/powerKw").asString()).contains("150");
    db.update("UPDATE power_nodes SET rated_capacity_kva = NULL WHERE code = 'ES1'");
    assertThat(post(c, "", plan(5, 6, "CHARGE")).data().at("/fieldErrors/powerKw").asString()).contains("没登记最大功率");
    db.update("UPDATE power_nodes SET rated_capacity_kva = 100 WHERE code = 'ES1'"); // 编完计划后改小，下发时也要拦
    assertThat(post(c, "/" + p.get("id").asString() + "/confirm", Map.of()).message()).contains("不能超过最大功率 100 kW");
    verify(devices, never()).send(any());

    JsonNode list = c.call("GET", "/power/storage-plans?status=PENDING&sort=-startAt", null).data();
    assertThat(list.get("total").asInt()).isEqualTo(2);
    assertThat(list.at("/items/0/modeText").asString()).isEqualTo("充电");
    assertThat(c.call("GET", "/power/storage-plans?date=2020-01-01", null).data().get("total").asInt()).isZero();
  }

  @Test
  void 十个人同时编同一时段_只成一个() throws Exception {
    Client c = dispatcher();
    Map<String, Object> body = plan(1, 2, "DISCHARGE");
    List<Integer> codes = new ArrayList<>();
    IntStream.range(0, 10).mapToObj(i -> CompletableFuture.supplyAsync(() -> {
      try {
        return post(c, "", body).code();
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    })).toList().forEach(f -> codes.add(f.join()));
    assertThat(codes).containsOnlyOnce(0);
    assertThat(db.queryForObject("SELECT count(*) FROM storage_plans", Integer.class)).isEqualTo(1);
  }

  @Test
  void 下发后按实测功率走到已完成() throws Exception {
    long id = sent(dispatcher());
    ArgumentCaptor<DeviceControl.Command> cmd = ArgumentCaptor.forClass(DeviceControl.Command.class);
    verify(devices).send(cmd.capture());
    assertThat(cmd.getValue().deviceId()).isEqualTo(77);
    assertThat(cmd.getValue().sourceId()).isEqualTo(id);
    assertThat(cmd.getValue().params()).containsEntry("mode", "DISCHARGE").containsKeys("planNo", "powerKw", "startAt", "endAt");
    assertThat(post(dispatcher(), "/" + id + "/confirm", Map.of()).code()).isEqualTo(40902);

    // 把时段挪到过去，好放实测数据进去
    OffsetDateTime start = now().minusMinutes(30);
    db.update("UPDATE storage_plans SET start_at = ?, end_at = ? WHERE id = ?", start, start.plusMinutes(20), id);
    sendAll(start.plusMinutes(1), "1", "1", "1", "180");
    plans.advance(start.plusMinutes(2));
    assertThat(row(id)).containsEntry("status", "SENT"); // 还没回执，测到放电也不算它的
    answer(id, "CMD-1", true, null);
    plans.advance(start.plusMinutes(2));
    assertThat(row(id)).containsEntry("status", "RUNNING");
    for (int i = 2; i <= 6; i++) sendAll(start.plusMinutes(i), "1", "1", "1", "180");
    sendAll(start.plusMinutes(7), "1", "1", "1", "-50"); // 反方向的不算
    plans.advance(start.plusMinutes(21));
    assertThat(row(id)).containsEntry("status", "RUNNING"); // 等最后几分钟的数
    plans.advance(start.plusMinutes(24));
    assertThat(row(id)).containsEntry("status", "FINISHED").containsEntry("actual_energy_kwh", new BigDecimal("18.000"));
  }

  @Test
  void 没执行_被拒绝_没回执_没读数都写明原因() throws Exception {
    long id = sent(dispatcher());
    answer(id, "别的指令", false, "x");
    assertThat(row(id)).containsEntry("status", "SENT");
    answer(id, "CMD-1", false, "电池温度过高");
    assertThat(row(id)).containsEntry("status", "FAILED").containsEntry("fail_reason", "电池温度过高");

    OffsetDateTime start = now().minusMinutes(30);
    String[] acked = {null, "now()", "now()"};
    String[] why = {"储能系统没有回执", "时段内没有收到储能读数，不知道有没有执行", "时段内没有测到放电"};
    for (int i = 0; i < 3; i++) {
      if (i == 2) sendAll(start.plusMinutes(1), "1", "1", "1", "0");
      db.update("UPDATE storage_plans SET status = 'SENT', fail_reason = NULL, start_at = ?, end_at = ?, acked_at = "
          + acked[i] + " WHERE id = ?", start, start.plusMinutes(20), id);
      plans.advance(now());
      assertThat(row(id)).containsEntry("status", "FAILED").containsEntry("fail_reason", why[i]);
    }
  }

  @Test
  void 储能没接好时下发失败_计划还是待下发() throws Exception {
    when(devices.send(any())).thenThrow(new BizException(ErrorCode.UPSTREAM_DOWN, "设备控制还没接好"));
    Client c = dispatcher();
    String id = post(c, "", plan(1, 2, "DISCHARGE")).data().get("id").asString();
    assertThat(post(c, "/" + id + "/confirm", Map.of()).message()).isEqualTo("设备控制还没接好");
    assertThat(row(Long.parseLong(id))).containsEntry("status", "PENDING").containsEntry("confirmed_by", null);
    db.update("UPDATE power_nodes SET device_id = NULL WHERE code = 'ES1'");
    assertThat(post(c, "/" + id + "/confirm", Map.of()).message()).contains("还没接入");
  }

  @Test
  void 取消_待下发的直接取消_已下发的等储能答复() throws Exception {
    Client c = dispatcher();
    String first = post(c, "", plan(1, 2, "DISCHARGE")).data().get("id").asString();
    assertThat(post(c, "/" + first + "/cancel", Map.of("reason", " ")).data().at("/fieldErrors/reason").asString()).isNotBlank();
    assertThat(post(c, "/" + first + "/cancel", Map.of("reason", "不用了")).data().get("statusText").asString()).isEqualTo("已取消");
    assertThat(post(c, "/" + first + "/cancel", Map.of("reason", "再来")).code()).isEqualTo(40902);

    long id = sent(c);
    answer(id, "CMD-1", true, null);
    when(devices.send(any())).thenReturn("CMD-2");
    JsonNode p = post(c, "/" + id + "/cancel", Map.of("reason", "负荷降了")).data();
    assertThat(p.get("cancelling").asBoolean()).isTrue();
    assertThat(p.get("statusText").asString()).isEqualTo("已下发");
    assertThat(post(c, "/" + id + "/cancel", Map.of("reason", "再点")).message()).contains("正在取消");
    answer(id, "CMD-2", false, "正在充电");
    assertThat(row(id)).containsEntry("status", "SENT").containsEntry("cancel_command_no", null)
        .containsEntry("fail_reason", "取消没成功：正在充电");
    post(c, "/" + id + "/cancel", Map.of("reason", "负荷降了"));
    answer(id, "CMD-2", true, null);
    assertThat(row(id)).containsEntry("status", "CANCELLED").containsEntry("cancel_reason", "负荷降了");
  }

  @Test
  void 取消没答复_到点结束后显示最终状态_迟到的回执不改结果() throws Exception {
    Client c = dispatcher();
    OffsetDateTime start = now().minusMinutes(30);
    for (boolean ran : List.of(true, false)) {
      when(devices.send(any())).thenReturn("CMD-1");
      long id = sent(c);
      answer(id, "CMD-1", true, null);
      when(devices.send(any())).thenReturn("CMD-2");
      assertThat(post(c, "/" + id + "/cancel", Map.of("reason", "负荷降了")).data().get("cancelling").asBoolean()).isTrue();
      db.update("UPDATE storage_plans SET start_at = ?, end_at = ? WHERE id = ?", start, start.plusMinutes(20), id);
      sendAll(start.plusMinutes(1), "1", "1", "1", ran ? "180" : "0");
      plans.advance(now());
      String last = ran ? "FINISHED" : "FAILED";
      for (boolean ok : List.of(true, false)) {
        JsonNode p = c.call("GET", "/power/storage-plans?status=" + last, null).data().at("/items/0");
        assertThat(p.get("id").asString()).isEqualTo(String.valueOf(id));
        assertThat(p.get("cancelling").asBoolean()).isFalse();
        answer(id, "CMD-2", ok, ok ? null : "晚了");
        assertThat(row(id)).containsEntry("status", last);
      }
    }
  }

  @Test
  void 到点没下发的自动取消() throws Exception {
    Client c = dispatcher();
    long id = Long.parseLong(post(c, "", plan(1, 2, "DISCHARGE")).data().get("id").asString());
    db.update("UPDATE storage_plans SET start_at = now() - interval '1 minute' WHERE id = ?", id);
    assertThat(post(c, "/" + id + "/confirm", Map.of()).message()).contains("已经过了");
    plans.advance(now());
    assertThat(row(id)).containsEntry("status", "CANCELLED").containsEntry("cancel_reason", "到开始时间还没有下发");
  }

  @Test
  void 收到读数就推送给看供配电的人() throws Exception {
    Client c = dispatcher();
    Socket s = new Socket();
    s.open(c, "[\"power\"]");
    s.next();
    send(r("M1.POWER_KW", "1", now()));
    assertThat(s.next()).contains("\"topic\":\"power\"").contains("readings");
    post(c, "", plan(1, 2, "CHARGE"));
    assertThat(s.next()).contains("\"plan\"");
  }

  @Test
  void 给助手的数_发电和充放电按分钟折算() {
    var day = java.time.LocalDate.of(2026, 1, 5);
    assertThat(facts.facts(day, null)).isEmpty();
    db.update("INSERT INTO power_minutely (minute_at, pv_kw, storage_kw, quality) SELECT '2026-01-05 00:00+08'::timestamptz + i * interval '1 minute', "
        + "60, CASE WHEN i < 30 THEN 120 ELSE -60 END, 'GOOD' FROM generate_series(0, 89) i WHERE i <> 50");
    var all = facts.facts(day, null);
    assertThat(all).hasSize(2);
    assertThat((BigDecimal) all.get(0).data().get("发电量 kWh")).isEqualByComparingTo("89");
    assertThat(all.get(0).data().get("缺数的分钟")).isEqualTo(1L);
    assertThat((BigDecimal) all.get(1).data().get("放电量 kWh")).isEqualByComparingTo("60");
    assertThat((BigDecimal) all.get(1).data().get("充电量 kWh")).isEqualByComparingTo("59");
  }
}
