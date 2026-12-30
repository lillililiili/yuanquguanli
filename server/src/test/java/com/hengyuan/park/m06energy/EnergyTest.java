package com.hengyuan.park.m06energy;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.AlarmReporter.Signal;
import com.hengyuan.park.common.contract.CommandFinished;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m07power.LoadMeasured;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import tools.jackson.databind.JsonNode;

/** M06 能源管理。 */
class EnergyTest extends ApiTestBase {
  @Autowired ApplicationEventPublisher events;
  @Autowired StrategyService strategies;
  @Autowired EnergyFacts facts;
  @MockitoBean DeviceControl devices;
  /** 真的是 M04 的，平时不让它写库。 */
  @MockitoSpyBean AlarmReporter alarms;

  /** 过去的一天，测试几点跑都一样。 */
  static final LocalDate DAY = LocalDate.now(JsonConfig.BEIJING).minusDays(10);

  long building;
  long building2;
  long floor;
  long floor2;
  long device;
  final Map<String, Long> meter = new HashMap<>();
  final Map<String, Long> point = new HashMap<>();

  @BeforeEach
  void park() {
    clean();
    addUser("leader", "PARK_LEADER");
    addUser("dispatcher", "DISPATCHER");
    building = db.queryForObject("INSERT INTO buildings (code, name, floor_count) VALUES ('E06A','甲楼',2) RETURNING id", Long.class);
    building2 = db.queryForObject("INSERT INTO buildings (code, name, floor_count) VALUES ('E06B','乙楼',1) RETURNING id", Long.class);
    floor = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?,1,'1F') RETURNING id", Long.class, building);
    floor2 = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?,2,'2F') RETURNING id", Long.class, building);
    long sub = db.queryForObject("SELECT min(id) FROM subsystems", Long.class);
    device = db.queryForObject("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id) "
        + "VALUES ('E06-1','电表箱','METER',?,?,?) RETURNING id", Long.class, sub, building, floor);
    db.update("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id) "
        + "VALUES ('E06-2','风机','FAN',?,?,?)", sub, building, floor2);
    db.update("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id) VALUES ('E06-3','风机','FAN',?,?)", sub, building2);
    when(devices.send(any())).thenReturn("CMD-1", "CMD-2");
    doNothing().when(alarms).report(any());
    doNothing().when(alarms).recovered(any(), any(), any());
  }

  @AfterEach
  void clean() {
    for (String t : List.of("load_alarms", "peak_strategies", "load_forecasts", "energy_slots", "energy_daily", "energy_hourly",
        "energy_meters", "carbon_targets")) db.update("DELETE FROM " + t);
    db.update("DELETE FROM load_limits WHERE valid_from > '2020-02-01'");
    db.update("DELETE FROM carbon_factors WHERE valid_from > '2020-02-01'");
    db.update("DELETE FROM device_points WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'E06-%')");
    db.update("DELETE FROM devices WHERE asset_no LIKE 'E06-%'");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code LIKE 'E06%')");
    db.update("DELETE FROM buildings WHERE code LIKE 'E06%'");
  }

  long newPoint(String code, String unit) {
    return db.queryForObject("INSERT INTO device_points (device_id, code, name, unit) VALUES (?,?,?,?) RETURNING id",
        Long.class, device, code, code + "累计电量", unit);
  }

  void meter(String no, String scope, String category, Long buildingId, Long floorId, int ratio) {
    long p = newPoint(no, "kWh");
    point.put(no, p);
    meter.put(no, db.queryForObject("INSERT INTO energy_meters (meter_no, name, device_id, point_id, scope, category, "
        + "building_id, floor_id, ratio) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id", Long.class,
        no, no, device, p, scope, category, buildingId, floorId, ratio));
  }

  /** 例 at(0, "09:30") */
  static OffsetDateTime at(int day, String time) {
    return OffsetDateTime.parse(DAY.plusDays(day) + "T" + time + ":00+08:00");
  }

  Reading r(String no, String value, OffsetDateTime at) {
    return r(no, value, "GOOD", at);
  }

  Reading r(String no, String value, String quality, OffsetDateTime at) {
    return new Reading(point.get(no), device, no, value == null ? null : new BigDecimal(value), null, quality, at, false);
  }

  void send(Reading... all) {
    events.publishEvent(new ReadingsReceived(List.of(all)));
  }

  /** 整天一小时两条，每小时用 perHour 度。 */
  void wholeDay(String no, int day, int from, int perHour) {
    Reading[] all = new Reading[25];
    for (int h = 0; h <= 24; h++) {
      all[h] = r(no, String.valueOf(from + h * perHour), OffsetDateTime.parse(DAY.plusDays(day) + "T00:00:00+08:00").plusHours(h));
    }
    send(all);
  }

  Client as(String name) throws Exception {
    return new Client().login(name, PASSWORD);
  }

  JsonNode get(String path) throws Exception {
    Reply r = boss().call("GET", path, null);
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  BigDecimal hour(String no, OffsetDateTime at) {
    return db.queryForObject("SELECT energy_kwh FROM energy_hourly WHERE meter_id = ? AND hour_start = ?", BigDecimal.class,
        meter.get(no), at);
  }

  String hourQuality(String no, OffsetDateTime at) {
    return db.queryForObject("SELECT quality FROM energy_hourly WHERE meter_id = ? AND hour_start = ?", String.class,
        meter.get(no), at);
  }

  Map<String, Object> day(String no, int day) {
    return db.queryForMap("SELECT * FROM energy_daily WHERE meter_id = ? AND stat_date = ?", meter.get(no), DAY.plusDays(day));
  }

  static void num(Object got, String want) {
    if (got instanceof JsonNode n) got = n.isNull() ? null : n.decimalValue();
    if (want == null) assertThat(got).isNull();
    else assertThat((BigDecimal) got).isEqualByComparingTo(want);
  }

  // ———— 用电统计 ————

  @Test
  void 用电量是两小时末尾读数之差_乘倍率_晚到的数补进来重算() {
    meter("P", "PARK", null, null, null, 10);
    send(r("P", "100", at(0, "00:01")), r("P", "104", at(0, "00:59")), r("P", "112", at(0, "02:30")));
    num(hour("P", at(0, "00:00")), "40");
    // 01 点还没到，02 点只能从自己的第一条算
    num(hour("P", at(0, "02:00")), "0");
    assertThat(hourQuality("P", at(0, "02:00"))).isEqualTo("MISSING");
    num(day("P", 0).get("energy_kwh"), "120");

    send(r("P", "107", at(0, "01:58")), r("P", "105", at(0, "01:02")));
    num(hour("P", at(0, "01:00")), "30");
    num(hour("P", at(0, "02:00")), "50");
    assertThat(hourQuality("P", at(0, "02:00"))).isEqualTo("GOOD");
    num(day("P", 0).get("energy_kwh"), "120");
    num(day("P", 0).get("carbon_kg"), "60");
    assertThat(day("P", 0).get("quality")).isEqualTo("GOOD");
  }

  @Test
  void 同一批发两遍结果不变_空值缺测和超前的不算() {
    meter("P", "PARK", null, null, null, 1);
    for (int i = 0; i < 2; i++) {
      send(r("P", "10", at(0, "00:00")), r("P", "15", at(0, "00:50")), r("P", null, at(0, "00:55")),
          r("P", "99", "MISSING", at(0, "00:56")), r("P", "-3", at(0, "00:57")),
          r("P", "500", OffsetDateTime.now().plusHours(2)));
    }
    num(hour("P", at(0, "00:00")), "5");
    assertThat(db.queryForObject("SELECT count(*) FROM energy_hourly", Integer.class)).isEqualTo(1);
  }

  @Test
  void 跨天接着算_半路才有数的那天标缺测() {
    meter("P", "PARK", null, null, null, 1);
    send(r("P", "100", at(0, "20:00")), r("P", "130", at(0, "23:59")));
    num(day("P", 0).get("energy_kwh"), "30");
    assertThat(day("P", 0).get("quality")).isEqualTo("MISSING");
    send(r("P", "131", at(1, "00:20")), r("P", "150", at(1, "10:00")));
    num(day("P", 1).get("energy_kwh"), "20");
    assertThat(day("P", 1).get("quality")).isEqualTo("GOOD");
  }

  @Test
  void 换表读数变小_不出现负数() {
    meter("P", "PARK", null, null, null, 1);
    send(r("P", "9000", at(0, "00:00")), r("P", "9010", at(0, "00:59")), r("P", "2", at(0, "01:10")), r("P", "7", at(0, "01:59")),
        r("P", "9", at(0, "02:59")));
    num(hour("P", at(0, "01:00")), "5");
    assertThat(hourQuality("P", at(0, "01:00"))).isEqualTo("MISSING");
    num(hour("P", at(0, "02:00")), "2");
    num(day("P", 0).get("energy_kwh"), "17");
  }

  @Test
  void 电表改了归属_旧记录不变() {
    meter("C", "CATEGORY", "HVAC", building, null, 1);
    send(r("C", "0", at(0, "00:00")), r("C", "5", at(0, "00:59")));
    db.update("UPDATE energy_meters SET category = 'POWER', building_id = ? WHERE meter_no = 'C'", building2);
    send(r("C", "6", at(0, "00:59")), r("C", "9", at(0, "02:59")));
    assertThat(db.queryForList("SELECT category_snapshot || building_name_snapshot FROM energy_hourly ORDER BY hour_start",
        String.class)).containsExactly("HVAC甲楼", "POWER乙楼");
  }

  @Test
  void 汇总_和昨天同时刻比_总表和分项的差额() throws Exception {
    meter("P", "PARK", null, null, null, 1);
    meter("H", "CATEGORY", "HVAC", building, null, 1);
    meter("L", "CATEGORY", "LIGHTING", building, null, 1);
    wholeDay("P", 0, 0, 10);
    // 第二天到 02:30 共 30 度，前一天末尾读数是 230
    send(r("P", "242", at(1, "00:59")), r("P", "254", at(1, "01:59")), r("P", "260", at(1, "02:30")));
    send(r("H", "0", at(1, "00:00")), r("H", "15", at(1, "02:30")), r("L", "0", at(1, "00:00")), r("L", "5", at(1, "02:30")));
    JsonNode s = get("/energy/summary?date=" + DAY.plusDays(1));
    num(s.get("energyKwh"), "30");
    // 前一天第 0 小时 0 度（读数都在整点），01、02 点各 10 度，02 点只算一半
    num(s.get("yesterdaySameTimeKwh"), "15");
    num(s.get("changePct"), "100");
    num(s.get("carbonKg"), "15");
    num(s.get("limitKw"), "900");
    num(s.get("balanceDiffKwh"), "10");
    assertThat(s.get("qualityText").asString()).isEqualTo("正常");

    JsonNode none = get("/energy/summary?date=" + DAY.minusDays(3));
    num(none.get("energyKwh"), null);
    num(none.get("changePct"), null);
    num(none.get("balanceDiffKwh"), null);
    assertThat(none.get("quality").asString()).isEqualTo("MISSING");
  }

  @Test
  void 昨天缺了一小时就不比() throws Exception {
    meter("P", "PARK", null, null, null, 1);
    send(r("P", "0", at(0, "00:00")), r("P", "10", at(0, "00:59")), r("P", "30", at(0, "02:59")), r("P", "200", at(0, "23:59")));
    send(r("P", "210", at(1, "00:59")), r("P", "220", at(1, "01:59")), r("P", "230", at(1, "02:59")));
    JsonNode s = get("/energy/summary?date=" + DAY.plusDays(1));
    num(s.get("energyKwh"), "30");
    num(s.get("yesterdaySameTimeKwh"), null);
    num(s.get("changePct"), null);
  }

  @Test
  void 分项占比_逐时_流向() throws Exception {
    meter("P", "PARK", null, null, null, 1);
    meter("H", "CATEGORY", "HVAC", building, null, 1);
    meter("L", "CATEGORY", "LIGHTING", building2, null, 1);
    send(r("P", "0", at(0, "00:00")), r("P", "100", at(0, "00:59")), r("H", "0", at(0, "00:00")), r("H", "60", at(0, "00:59")),
        r("L", "0", at(0, "00:00")), r("L", "20", at(0, "00:59")));
    JsonNode c = get("/energy/by-category?startDate=" + DAY + "&endDate=" + DAY.plusDays(1));
    num(c.get("totalKwh"), "80");
    assertThat(c.get("items")).hasSize(4);
    assertThat(c.get("items").get(0).get("categoryText").asString()).isEqualTo("空调");
    num(c.get("items").get(0).get("sharePct"), "75");
    num(c.get("items").get(2).get("energyKwh"), null);

    assertThat(get("/energy/hourly?date=" + DAY).get("items")).hasSize(2);
    JsonNode one = get("/energy/hourly?category=LIGHTING&date=" + DAY).get("items");
    assertThat(one).hasSize(1);
    num(one.get(0).get("energyKwh"), "20");

    JsonNode f = get("/energy/flow?date=" + DAY);
    num(f.get("totalKwh"), "100");
    assertThat(f.get("items")).hasSize(2);
    assertThat(f.get("items").get(0).get("buildingName").asString()).isEqualTo("甲楼");
  }

  @Test
  void 楼栋有自己的表就用它_没有就加楼层表_没装表的说没装() throws Exception {
    meter("F1", "FLOOR", null, building, floor, 1);
    meter("F2", "FLOOR", null, building, floor2, 1);
    send(r("F1", "0", at(0, "00:00")), r("F1", "7", at(0, "00:59")), r("F2", "0", at(0, "00:00")), r("F2", "5", at(0, "00:59")));
    num(buildingRow(building).get("energyKwh"), "12");
    assertThat(buildingRow(building2).get("metered").asBoolean()).isFalse();
    num(buildingRow(building2).get("energyKwh"), null);
    meter("B", "BUILDING", null, building, null, 1);
    send(r("B", "0", at(0, "00:00")), r("B", "13", at(0, "00:59")));
    num(buildingRow(building).get("energyKwh"), "13");

    JsonNode floors = get("/energy/by-floor?buildingId=" + building + "&date=" + DAY).get("items");
    assertThat(floors).hasSize(2);
    assertThat(floors.get(0).get("floorName").asString()).isEqualTo("2F");
    num(floors.get(0).get("energyKwh"), "5");
    assertThat(boss().call("GET", "/energy/by-floor", null).code()).isEqualTo(ErrorCode.BAD_REQUEST.code);
  }

  JsonNode buildingRow(long id) throws Exception {
    for (JsonNode n : get("/energy/by-building?date=" + DAY).get("items")) {
      if (n.get("buildingId").asString().equals(String.valueOf(id))) return n;
    }
    throw new AssertionError("没有这栋楼");
  }

  @Test
  void 碳排放按天出_没数的日子空着_因子改了旧日子不变() throws Exception {
    meter("P", "PARK", null, null, null, 1);
    send(r("P", "0", at(0, "00:00")), r("P", "100", at(0, "00:59")));
    db.update("INSERT INTO carbon_factors (energy_type, factor, valid_from, source) VALUES ('ELECTRICITY', 0.9, ?, '测试')", DAY);
    send(r("P", "200", at(0, "01:59")));
    num(day("P", 0).get("carbon_kg"), "100");
    JsonNode c = get("/energy/carbon-daily?startDate=" + DAY.minusDays(1) + "&endDate=" + DAY.plusDays(1));
    assertThat(c.get("items")).hasSize(2);
    num(c.get("items").get(0).get("carbonKg"), null);
    num(c.get("items").get(1).get("carbonKg"), "100");
    num(c.get("targetT"), null);
    num(c.get("usedT"), "0.1");
    assertThat(boss().call("GET", "/energy/carbon-daily?startDate=" + DAY + "&endDate=" + DAY, null).code())
        .isEqualTo(ErrorCode.BAD_REQUEST.code);
  }

  @Test
  void 没有预测就是空_有就取最近一批() throws Exception {
    assertThat(get("/energy/load-curve?date=" + DAY).get("forecast").isNull()).isTrue();
    for (String b : List.of("1", "2")) {
      db.update("INSERT INTO load_forecasts (batch_no, target_time, forecast_kw, model_name_snapshot, generated_at) "
          + "VALUES (?, ?, ?, '负荷预测', ?)", b, at(0, "15:00"), 900 + Integer.parseInt(b), at(0, "0" + b + ":00"));
    }
    JsonNode f = get("/energy/load-curve?date=" + DAY).get("forecast");
    assertThat(f.get("items")).hasSize(1);
    num(f.get("items").get(0).get("forecastKw"), "902");
  }

  // ———— 超限 ————

  void load(int minute, String kw) {
    events.publishEvent(new LoadMeasured(at(0, "15:00").plusMinutes(minute), new BigDecimal(kw)));
  }

  @Test
  void 超上限只报一次_降下来报恢复_中途改上限不影响这一次() {
    load(0, "900");
    verify(alarms, never()).report(any());
    load(1, "900.01");
    load(2, "950");
    ArgumentCaptor<Signal> s = ArgumentCaptor.forClass(Signal.class);
    verify(alarms, times(1)).report(s.capture());
    assertThat(s.getValue().category()).isEqualTo("ENERGY");
    assertThat(s.getValue().threshold()).isEqualByComparingTo("900");
    db.update("INSERT INTO load_limits (limit_kw, valid_from) VALUES (1000, ?)", at(0, "15:03"));
    load(4, "920");
    verify(alarms, never()).recovered(any(), any(), any());
    load(5, "880");
    verify(alarms).recovered(eq("M06"), eq(s.getValue().signalNo()), any());
    num(db.queryForObject("SELECT peak_kw FROM load_alarms", BigDecimal.class), "950");
    load(6, "990");
    verify(alarms, times(1)).report(any());
    load(7, "1001");
    verify(alarms, times(2)).report(any());
  }

  @Test
  void 事件归档了还在超限_按现在的上限重新报() {
    load(1, "950");
    ArgumentCaptor<Signal> s = ArgumentCaptor.forClass(Signal.class);
    verify(alarms, times(1)).report(s.capture());
    doReturn(at(0, "15:02")).when(alarms).archivedAt("M06", s.getValue().signalNo());
    load(2, "950");
    verify(alarms, times(1)).report(any());
    load(3, "960");
    load(4, "960");
    verify(alarms, times(2)).report(any());
    verify(alarms, never()).recovered(any(), any(), any());
  }

  @Test
  void 作废填错的上限_按它报的超限跟着恢复() throws Exception {
    db.update("INSERT INTO load_limits (limit_kw, valid_from) VALUES (90, ?)", at(0, "14:00"));
    load(1, "500");
    verify(alarms, times(1)).report(any());
    db.update("UPDATE load_limits SET voided_at = ? WHERE limit_kw = 90", at(0, "15:02"));
    load(3, "500");
    load(4, "500");
    verify(alarms, times(1)).recovered(any(), any(), any());
  }

  @Test
  void 负荷上限太大不让存_填错的能作废_至少留一条() throws Exception {
    assertThat(post("/energy/load-limits", map("limitKw", 99_999_999)).data().at("/fieldErrors/limitKw").asString()).contains("99999");
    assertThat(post("/energy/load-limits", map("limitKw", 0.5)).code()).isEqualTo(ErrorCode.BAD_REQUEST.code);
    String wrong = post("/energy/load-limits", map("limitKw", 9500)).data().get("id").asString();
    num(get("/energy/summary").get("limitKw"), "9500");
    JsonNode v = post("/energy/load-limits/" + wrong + "/void", null).data();
    assertThat(v.get("voidedByName").asString()).isEqualTo("测试boss");
    num(get("/energy/summary").get("limitKw"), "900");
    assertThat(post("/energy/load-limits/" + wrong + "/void", null).code()).isEqualTo(ErrorCode.WRONG_STATUS.code);
    String last = get("/energy/load-limits").get(1).get("id").asString();
    assertThat(post("/energy/load-limits/" + last + "/void", null).message()).contains("只剩这一条");
    num(get("/energy/summary").get("limitKw"), "900");
  }

  @Test
  void 超上限真的生成一个事件_恢复后事件里有记录() {
    doCallRealMethod().when(alarms).report(any());
    doCallRealMethod().when(alarms).recovered(any(), any(), any());
    try {
      load(20, "938.6");
      load(21, "870");
      Map<String, Object> e = db.queryForMap("SELECT id, title, category FROM events WHERE dedup_key LIKE 'M06:%'");
      assertThat(e.get("title")).isEqualTo("园区负荷超过上限");
      assertThat(e.get("category")).isEqualTo("ENERGY");
      assertThat(db.queryForObject("SELECT count(*) FROM event_timelines WHERE event_id = ? AND action = '告警恢复'", Integer.class,
          e.get("id"))).isEqualTo(1);
    } finally {
      String mine = " WHERE event_id IN (SELECT id FROM events WHERE dedup_key LIKE 'M06:%')";
      for (String t : List.of("event_linkages", "event_timelines", "alarm_signals")) db.update("DELETE FROM " + t + mine);
      db.update("DELETE FROM notifications WHERE biz_type = 'event' AND biz_id IN (SELECT id FROM events WHERE dedup_key LIKE 'M06:%')");
      db.update("DELETE FROM events WHERE dedup_key LIKE 'M06:%'");
    }
  }

  // ———— 削峰方案 ————

  long strategy(OffsetDateTime start, OffsetDateTime end) {
    return db.queryForObject("INSERT INTO peak_strategies (title, actions, start_at, end_at, forecast_peak_kw_snapshot, "
        + "limit_kw_snapshot, expected_cut_kw, status) VALUES ('冷机错峰', ?::jsonb, ?, ?, 940, 900, 60, 'SUGGESTED') RETURNING id",
        Long.class, """
        [{"deviceId":11,"deviceName":"1 号冷机","action":"负荷降到 70%","command":"SET_LOAD","params":{"pct":70},"cutKw":40},
         {"deviceId":12,"deviceName":"2 号冷机","action":"关机","command":"STOP","params":{},"cutKw":20}]""", start, end);
  }

  Reply adopt(Client c, long id) throws Exception {
    return c.call("POST", "/energy/strategies/" + id + "/adopt", Map.of("reason", "负荷要超了"), "Idempotency-Key", key());
  }

  @Test
  void 采纳后逐台下发_回执写到每一台_只能采纳一次() throws Exception {
    OffsetDateTime now = OffsetDateTime.now().truncatedTo(ChronoUnit.SECONDS);
    long id = strategy(now.minusMinutes(1), now.plusHours(1));
    assertThat(adopt(as("viewer"), id).code()).isEqualTo(ErrorCode.FORBIDDEN.code);
    Reply r = adopt(as("dispatcher"), id);
    assertThat(r.code()).as(r.toString()).isZero();
    assertThat(r.data().get("statusText").asString()).isEqualTo("已采纳");
    assertThat(r.data().get("adoptedByName").asString()).isEqualTo("测试dispatcher");
    ArgumentCaptor<DeviceControl.Command> cmd = ArgumentCaptor.forClass(DeviceControl.Command.class);
    verify(devices, times(2)).send(cmd.capture());
    assertThat(cmd.getAllValues().getFirst().command()).isEqualTo("SET_LOAD");
    assertThat(cmd.getAllValues().getFirst().sourceId()).isEqualTo(id);
    assertThat(adopt(as("dispatcher"), id).code()).isEqualTo(ErrorCode.WRONG_STATUS.code);

    events.publishEvent(new CommandFinished("CMD-1", "PEAK_STRATEGY", id, true, null));
    events.publishEvent(new CommandFinished("CMD-2", "PEAK_STRATEGY", id, false, "设备没回应"));
    events.publishEvent(new CommandFinished("CMD-9", "STORAGE_PLAN", id, false, "别人的"));
    strategies.advance(now);
    JsonNode one = get("/energy/strategies?date=" + LocalDate.now(JsonConfig.BEIJING)).get("items").get(0);
    assertThat(one.get("statusText").asString()).isEqualTo("执行中");
    assertThat(one.get("actions").get(0).get("statusText").asString()).isEqualTo("执行成功");
    assertThat(one.get("actions").get(1).get("failReason").asString()).isEqualTo("设备没回应");
  }

  @Test
  void 有一台下不了_整个方案不采纳() throws Exception {
    OffsetDateTime now = OffsetDateTime.now();
    long id = strategy(now, now.plusHours(1));
    when(devices.send(any())).thenReturn("CMD-1").thenThrow(new BizException(ErrorCode.WRONG_STATUS, "设备离线"));
    assertThat(adopt(as("dispatcher"), id).message()).isEqualTo("设备离线");
    assertThat(db.queryForObject("SELECT status FROM peak_strategies", String.class)).isEqualTo("SUGGESTED");
  }

  @Test
  void 到点结束算实际降了多少_没人采纳的过期() throws Exception {
    long done = strategy(at(0, "15:00"), at(0, "16:00"));
    db.update("UPDATE peak_strategies SET status = 'RUNNING' WHERE id = ?", done);
    db.update("INSERT INTO power_minutely (minute_at, load_kw, quality) VALUES (?, 870, 'GOOD'), (?, 885.5, 'GOOD')",
        at(0, "15:10"), at(0, "15:20"));
    long missed = strategy(at(0, "15:00"), at(0, "16:00"));
    assertThat(adopt(as("dispatcher"), missed).code()).isEqualTo(ErrorCode.WRONG_STATUS.code);
    strategies.advance(at(0, "15:30"));
    assertThat(status(missed)).isEqualTo("SUGGESTED");
    strategies.advance(OffsetDateTime.now());
    assertThat(status(done)).isEqualTo("FINISHED");
    assertThat(status(missed)).isEqualTo("EXPIRED");
    num(db.queryForObject("SELECT actual_cut_kw FROM peak_strategies WHERE id = ?", BigDecimal.class, done), "54.5");
    db.update("DELETE FROM power_minutely WHERE minute_at IN (?, ?)", at(0, "15:10"), at(0, "15:20"));
  }

  String status(long id) {
    return db.queryForObject("SELECT status FROM peak_strategies WHERE id = ?", String.class, id);
  }

  // ———— 能源参数 ————

  Reply post(String path, Object body) throws Exception {
    return boss().call("POST", path, body, "Idempotency-Key", key());
  }

  static Map<String, Object> map(Object... kv) {
    Map<String, Object> m = new HashMap<>();
    for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
    return m;
  }

  @Test
  void 负荷上限和碳排放参数_只能管以后的() throws Exception {
    LocalDate today = LocalDate.now(JsonConfig.BEIJING);
    assertThat(post("/energy/load-limits", map("limitKw", 0)).code()).isEqualTo(ErrorCode.BAD_REQUEST.code);
    assertThat(post("/energy/load-limits", map("limitKw", 950, "validFrom", at(0, "00:00").toString())).code())
        .isEqualTo(ErrorCode.BAD_REQUEST.code);
    assertThat(post("/energy/load-limits", map("limitKw", 950)).code()).isZero();
    num(get("/energy/summary").get("limitKw"), "950");
    num(get("/energy/summary?date=" + DAY).get("limitKw"), "900");
    JsonNode limits = get("/energy/load-limits");
    assertThat(limits).hasSize(2);
    assertThat(limits.get(0).get("setByName").asString()).isEqualTo("测试boss");

    assertThat(post("/energy/carbon-factors", map("factor", 0.58, "validFrom", today.minusDays(1).toString(), "source", "测试")).code())
        .isEqualTo(ErrorCode.BAD_REQUEST.code);
    Map<String, Object> f = map("factor", 0.58, "validFrom", today.toString(), "source", "测试");
    assertThat(post("/energy/carbon-factors", f).code()).isZero();
    assertThat(post("/energy/carbon-factors", f).code()).isEqualTo(ErrorCode.DUPLICATE.code);

    String month = DAY.toString().substring(0, 7);
    assertThat(post("/energy/carbon-targets", map("period", "2026-13", "targetT", 5)).code()).isEqualTo(ErrorCode.BAD_REQUEST.code);
    assertThat(post("/energy/carbon-targets", map("period", month, "targetT", 5)).code()).isZero();
    assertThat(post("/energy/carbon-targets", map("period", month, "targetT", 6.5)).code()).isZero();
    assertThat(get("/energy/carbon-targets")).hasSize(1);
    num(get("/energy/carbon-daily?startDate=" + DAY + "&endDate=" + DAY.plusDays(1)).get("targetT"), "6.5");
  }

  @Test
  void 电表_增改删和各种填错() throws Exception {
    long p1 = newPoint("X1", "kWh");
    long p2 = newPoint("X2", "kWh");
    newPoint("X3", "kW");
    assertThat(get("/energy/meter-points?keyword=e06-1")).hasSize(2);
    Reply a = post("/energy/meters", map("meterNo", "T-1", "name", "总表", "pointId", p1, "scope", "PARK", "ratio", 1));
    assertThat(a.code()).as(a.toString()).isZero();
    assertThat(a.data().get("deviceName").asString()).isEqualTo("电表箱");
    long id = Long.parseLong(a.data().get("id").asString());
    assertThat(get("/energy/meter-points?keyword=e06-1")).hasSize(1);
    assertThat(get("/energy/meter-points?keyword=e06-1&meterId=" + id)).hasSize(2);

    Map<String, Object> b = map("meterNo", "T-2", "name", "空调", "pointId", p2, "scope", "CATEGORY", "buildingId", building,
        "parentMeterId", id, "ratio", 1);
    assertThat(post("/energy/meters", b).message()).contains("分项");
    b.put("category", "HVAC");
    b.put("pointId", p1);
    assertThat(post("/energy/meters", b).message()).contains("别的电表");
    b.put("pointId", p2);
    b.put("meterNo", "T-1");
    assertThat(post("/energy/meters", b).message()).contains("编号");
    b.put("meterNo", "T-2");
    b.put("buildingId", building2);
    b.put("floorId", floor);
    assertThat(post("/energy/meters", b).message()).contains("对不上");
    b.put("buildingId", building);
    Reply ok = post("/energy/meters", b);
    assertThat(ok.code()).as(ok.toString()).isZero();
    assertThat(ok.data().get("parentMeterName").asString()).isEqualTo("总表");
    long child = Long.parseLong(ok.data().get("id").asString());

    assertThat(boss().call("PUT", "/energy/meters/" + id, map("meterNo", "T-1", "name", "总表", "pointId", p1, "scope", "PARK",
        "ratio", 1, "parentMeterId", child)).message()).contains("下级");
    assertThat(boss().call("DELETE", "/energy/meters/" + id, null).code()).isEqualTo(ErrorCode.WRONG_STATUS.code);
    assertThat(boss().call("DELETE", "/energy/meters/" + child, null).code()).isZero();
    assertThat(boss().call("DELETE", "/energy/meters/" + id, null).code()).isZero();
    assertThat(get("/energy/meters").get("total").asInt()).isZero();
  }

  @Test
  void 给助手的数_没有就空着() {
    meter("P", "PARK", null, null, null, 1);
    assertThat(facts.facts(DAY, null)).isEmpty();
    send(r("P", "0", at(0, "00:00")), r("P", "100.26", at(0, "00:59")));
    var use = facts.facts(DAY, null);
    assertThat(use).hasSize(1);
    num(use.getFirst().data().get("用电量 kWh"), "100.3");
    num(use.getFirst().data().get("空调用电 kWh"), null);
    try {
      db.update("INSERT INTO power_minutely (minute_at, load_kw, quality) VALUES (?, 870, 'GOOD'), (?, 885.5, 'GOOD')",
          at(0, "15:10"), at(0, "15:20"));
      var load = facts.facts(DAY, null).get(1).data();
      num(load.get("最高负荷 kW"), "885.5");
      assertThat(load.get("出现时间")).isEqualTo("15:20");
    } finally {
      db.update("DELETE FROM power_minutely WHERE minute_at IN (?, ?)", at(0, "15:10"), at(0, "15:20"));
    }
  }

  @Test
  void 每天最高负荷_按北京时间分天_没数的日子也占一行() throws Exception {
    db.update("INSERT INTO power_minutely (minute_at, load_kw, quality) VALUES (?, 700, 'GOOD'), (?, 885.5, 'GOOD'), (?, 640, 'GOOD')",
        at(0, "00:00"), at(0, "15:20"), at(0, "23:59"));
    try {
      JsonNode items = get("/energy/load-daily?startDate=" + DAY.minusDays(1) + "&endDate=" + DAY.plusDays(1)).get("items");
      assertThat(items).hasSize(2);
      assertThat(items.get(0).get("date").asString()).isEqualTo(DAY.minusDays(1).toString());
      num(items.get(0).get("maxKw"), null);
      assertThat(items.get(0).get("maxAt").isNull()).isTrue();
      num(items.get(1).get("maxKw"), "885.5");
      assertThat(items.get(1).get("maxAt").asString()).startsWith(DAY + "T15:20");
    } finally {
      db.update("DELETE FROM power_minutely WHERE minute_at >= ? AND minute_at < ?", at(0, "00:00"), at(1, "00:00"));
    }
  }

  @Test
  void 综合态势能看汇总_曲线_分项() throws Exception {
    Client home = as("viewer");
    for (String p : List.of("summary", "load-curve", "load-daily", "by-category", "by-building")) {
      assertThat(home.call("GET", "/energy/" + p, null).code()).as(p).isZero();
    }
    assertThat(home.call("GET", "/energy/flow", null).code()).isEqualTo(ErrorCode.FORBIDDEN.code);
  }

  @Test
  void 没权限的看不到() throws Exception {
    for (String p : List.of("/energy/meters", "/energy/load-limits", "/energy/carbon-factors", "/energy/carbon-targets", "/energy/meter-points")) {
      assertThat(as("dispatcher").call("GET", p, null).code()).as(p).isEqualTo(ErrorCode.FORBIDDEN.code);
    }
    assertThat(as("guard").call("GET", "/energy/flow", null).code()).isEqualTo(ErrorCode.FORBIDDEN.code);
    assertThat(as("leader").call("GET", "/energy/summary", null).code()).isZero();
  }
}
