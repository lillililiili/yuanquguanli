package com.hengyuan.park.m11overview;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.JsonNode;

/** M11 园区大屏。 */
class ScreenTest extends ApiTestBase {
  @Autowired ApplicationEventPublisher events;
  long building;
  long bare;
  long device;
  final long[] floor = new long[2];
  final long[] point = new long[2];
  /** 最后一个满的 5 分钟从这时开始。 */
  OffsetDateTime last;

  @BeforeEach
  void park() {
    clean();
    last = OffsetDateTime.ofInstant(Instant.ofEpochSecond(OffsetDateTime.now().toEpochSecond() / 300 * 300 - 300), ZoneOffset.UTC);
    building = id("INSERT INTO buildings (code, name, floor_count) VALUES ('S11A','甲楼',2) RETURNING id");
    bare = id("INSERT INTO buildings (code, name, floor_count) VALUES ('S11B','没装表的楼',1) RETURNING id");
    long sub = id("SELECT min(id) FROM subsystems");
    for (int i = 0; i < 2; i++) {
      floor[i] = id("INSERT INTO floors (building_id, floor_no, name) VALUES (" + building + "," + (i + 1) + ",'" + (i + 1) + "F') RETURNING id");
      device = id("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id) VALUES ('S11-" + i + "','电表','METER',"
          + sub + "," + building + "," + floor[i] + ") RETURNING id");
      point[i] = id("INSERT INTO device_points (device_id, code, name, unit) VALUES (" + device + ",'e','电量','kWh') RETURNING id");
      id("INSERT INTO energy_meters (meter_no, name, device_id, point_id, scope, building_id, floor_id, ratio) VALUES ('S11-" + i
          + "','表'," + device + "," + point[i] + ",'FLOOR'," + building + "," + floor[i] + ",10) RETURNING id");
    }
    id("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id) VALUES ('S11-9','风机','FAN'," + sub + "," + bare + ") RETURNING id");
  }

  @AfterEach
  void clean() {
    String mine = "(SELECT id FROM energy_meters WHERE meter_no LIKE 'S11-%')";
    for (String t : List.of("energy_slots", "energy_hourly", "energy_daily")) db.update("DELETE FROM " + t + " WHERE meter_id IN " + mine);
    db.update("DELETE FROM energy_meters WHERE meter_no LIKE 'S11-%'");
    db.update("DELETE FROM device_points WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'S11-%')");
    db.update("DELETE FROM devices WHERE asset_no LIKE 'S11-%'");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code LIKE 'S11%')");
    db.update("DELETE FROM buildings WHERE code LIKE 'S11%'");
    db.update("DELETE FROM parking_spaces WHERE zone = 'S11'");
  }

  long id(String sql) {
    return db.queryForObject(sql, Long.class);
  }

  /** 第 back 个满的 5 分钟里的最后一条，0 是最近一个。 */
  Reading r(int i, String value, int back) {
    return new Reading(point[i], device, "e", new BigDecimal(value), null, "GOOD", last.minusMinutes(5L * back).plusMinutes(4), false);
  }

  void send(List<Reading> all) {
    events.publishEvent(new ReadingsReceived(all));
  }

  static JsonNode find(JsonNode list, String key, long id) {
    for (JsonNode n : list) if (n.get(key).asString().equals(String.valueOf(id))) return n;
    throw new AssertionError("没有 " + id);
  }

  JsonNode screen() throws Exception {
    Reply r = new Client().login("viewer", PASSWORD).call("GET", "/overview/screen", null);
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  static void at(JsonNode series, int back, String want) {
    JsonNode v = series.get(series.size() - 1 - back);
    if (want == null) assertThat(v.isNull()).as(series.toString()).isTrue();
    else assertThat(v.decimalValue()).isEqualByComparingTo(want);
  }

  @Test
  void 负荷按五分钟平均_少一层整栋就是空的_断开不补() throws Exception {
    List<Reading> all = new ArrayList<>();
    // 一层：每 5 分钟走 0.5，倍率 10，就是 60 kW；第 2 个点没收到
    for (int back : new int[] {5, 4, 3, 1, 0}) all.add(r(0, String.valueOf(100 - back * 0.5), back));
    // 二层：每 5 分钟走 0.1，就是 12 kW
    for (int back = 5; back >= 0; back--) all.add(r(1, String.valueOf(50 - back * 0.1), back));
    send(all);
    JsonNode s = screen();
    assertThat(s.get("times")).hasSize(97);
    assertThat(OffsetDateTime.parse(s.get("times").get(96).asString()).toInstant()).isEqualTo(last.toInstant());
    JsonNode f = find(s.get("floors"), "floorId", floor[0]);
    assertThat(f.get("floorName").asString()).isEqualTo("1F");
    at(f.get("loadKw"), 0, "60");
    at(f.get("loadKw"), 1, null);
    at(f.get("loadKw"), 2, null);
    at(f.get("loadKw"), 3, "60");
    at(f.get("loadKw"), 5, null);
    JsonNode b = find(s.get("buildings"), "buildingId", building);
    assertThat(b.get("metered").asBoolean()).isTrue();
    assertThat(b.get("deviceTotal").asInt()).isEqualTo(2);
    assertThat(b.get("deviceOnline").isNull()).isTrue();
    at(b.get("loadKw"), 0, "72");
    at(b.get("loadKw"), 2, null);
    at(b.get("loadKw"), 3, "72");
    JsonNode none = find(s.get("buildings"), "buildingId", bare);
    assertThat(none.get("metered").asBoolean()).isFalse();
    assertThat(none.get("loadKw").isNull()).isTrue();
  }

  @Test
  void 一层有两块表就加起来() throws Exception {
    db.update("UPDATE energy_meters SET floor_id = ? WHERE meter_no = 'S11-1'", floor[0]);
    send(List.of(r(0, "1", 1), r(1, "1", 1), r(0, "2", 0), r(1, "2", 0)));
    JsonNode s = screen();
    at(find(s.get("floors"), "floorId", floor[0]).get("loadKw"), 0, "240");
    at(find(s.get("buildings"), "buildingId", building).get("loadKw"), 0, "240");
  }

  @Test
  void 换表和晚到的数() throws Exception {
    send(List.of(r(0, "900", 2), r(0, "3", 1), r(0, "4", 0)));
    JsonNode load = find(screen().get("floors"), "floorId", floor[0]).get("loadKw");
    at(load, 1, null);
    at(load, 0, "120");
    // 同一段里更早的一条晚到，不能盖掉末尾的
    send(List.of(new Reading(point[0], device, "e", new BigDecimal("3.5"), null, "GOOD", last.plusMinutes(1), true)));
    at(find(screen().get("floors"), "floorId", floor[0]).get("loadKw"), 0, "120");
  }

  @Test
  void 停车分区_没权限的看不到() throws Exception {
    db.update("INSERT INTO parking_spaces (space_no, zone, usage_type, status) VALUES ('S11-1','S11','GENERAL','FREE'), "
        + "('S11-2','S11','GENERAL','OCCUPIED'), ('S11-3','S11','GENERAL','RESERVED')");
    for (JsonNode z : screen().get("parkingZones")) {
      if (!z.get("zone").asString().equals("S11")) continue;
      assertThat(z.get("total").asInt()).isEqualTo(3);
      assertThat(z.get("free").asInt()).isEqualTo(1);
      assertThat(new Client().login("guard", PASSWORD).call("GET", "/overview/screen", null).code()).isEqualTo(ErrorCode.FORBIDDEN.code);
      return;
    }
    throw new AssertionError("没有分区");
  }
}
