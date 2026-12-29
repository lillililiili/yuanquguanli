package com.hengyuan.park.m11overview;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** 综合态势和园区图的汇总。 */
class OverviewTest extends ApiTestBase {
  long building;
  long empty;

  @BeforeEach
  void park() {
    clean();
    building = building("OV1", "总览测试楼", "54.13");
    empty = building("OV2", "空楼", null);
  }

  @AfterEach
  void clean() {
    db.update("DELETE FROM events");
    db.update("DELETE FROM device_states WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'OV-%')");
    db.update("DELETE FROM devices WHERE asset_no LIKE 'OV-%'");
    db.update("DELETE FROM buildings WHERE code LIKE 'OV%'");
  }

  private long building(String code, String name, String x) {
    return db.queryForObject("INSERT INTO buildings (code, name, floor_count, usage_type, map_x, map_y) "
        + "VALUES (?, ?, 1, 'OFFICE', ?::numeric, ?::numeric) RETURNING id", Long.class, code, name, x, x);
  }

  /** connection 为空表示从来没上报过。 */
  private void device(String no, String category, String subsystem, String connection) {
    long id = db.queryForObject("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id) "
        + "SELECT ?, ?, ?, id, ? FROM subsystems WHERE code = ? RETURNING id", Long.class, no, no, category, building, subsystem);
    if (connection != null) {
      db.update("INSERT INTO device_states (device_id, connection, display_status) VALUES (?, ?, ?)", id, connection,
          connection.equals("ONLINE") ? "ALARM" : connection);
    }
  }

  private void event(int no, String category, String level, String status, Long at, String assignee) {
    db.update("INSERT INTO events (event_no, title, category, level, source, status, dedup_key, occurred_at, building_id, "
        + "building_name_snapshot, floor_name_snapshot, close_type, assignee_id) VALUES (?, ?, ?, ?, 'MANUAL', ?, ?, "
        + "now() - make_interval(mins => ?), ?, ?, ?, ?, (SELECT id FROM users WHERE username = ?))",
        "OV-" + no, "事件" + no, category, level, status, "OV-" + no, no, at, at == null ? null : "总览测试楼", at == null ? null : "1F",
        status.equals("ARCHIVED") ? "HANDLED" : null, assignee);
  }

  private JsonNode find(JsonNode map, long id) {
    return map.get("buildings").valueStream().filter(b -> b.get("id").asString().equals(String.valueOf(id))).findFirst().orElseThrow();
  }

  @Test
  void 首页_设备在线率_最近事件只列20条_归档的不算() throws Exception {
    device("OV-1", "CAMERA", "SECURITY", "ONLINE"); // 在线但有告警，也算在线
    device("OV-2", "CAMERA", "SECURITY", "OFFLINE");
    device("OV-3", "METER", "ENERGY", null);
    for (int i = 1; i <= 22; i++) event(i, "FIRE", "NORMAL", "PENDING_NOTIFY", building, null);
    event(0, "FIRE", "URGENT", "ARCHIVED", building, null);
    event(30, "DEVICE", "IMPORTANT", "HANDLING", null, "guard");

    JsonNode d = new Client().login("viewer", PASSWORD).call("GET", "/overview/home", null).data();
    int all = db.queryForObject("SELECT count(*) FROM v_device_state", Integer.class);
    assertThat(d.at("/device/total").asInt()).isEqualTo(all);
    assertThat(d.at("/device/onlineCount").asInt()).isEqualTo(db.queryForObject(
        "SELECT count(*) FROM v_device_state WHERE connection = 'ONLINE'", Integer.class)).isPositive();
    assertThat(d.at("/events/openTotal").asInt()).isEqualTo(23);
    assertThat(d.at("/events/latest").size()).isEqualTo(20);
    JsonNode first = d.at("/events/latest/0");
    assertThat(first.get("title").asString()).isEqualTo("事件1");
    assertThat(first.get("categoryText").asString()).isEqualTo("消防");
    assertThat(first.get("levelText").asString()).isEqualTo("一般");
    assertThat(first.get("statusText").asString()).isEqualTo("待通知");
    assertThat(first.get("place").asString()).isEqualTo("总览测试楼 1F");
  }

  @Test
  void 一台都没上报过_在线率是空的_不是0() throws Exception {
    db.update("DELETE FROM device_states");
    device("OV-1", "CAMERA", "SECURITY", null);
    Client c = boss();
    JsonNode d = c.call("GET", "/overview/home", null).data().get("device");
    assertThat(d.get("total").asInt()).isPositive();
    assertThat(d.get("onlineRatePct").isNull()).isTrue();
    assertThat(c.call("GET", "/devices/stats", null).data().get("onlineRatePct").isNull()).isTrue();
    device("OV-2", "CAMERA", "SECURITY", "OFFLINE");
    assertThat(c.call("GET", "/overview/home", null).data().at("/device/onlineRatePct").asDouble(-1)).isZero();
  }

  @Test
  void 园区图_按楼栋数设备和事件_没上报过的写空() throws Exception {
    device("OV-1", "CAMERA", "SECURITY", "ONLINE");
    device("OV-2", "CAMERA", "SECURITY", "OFFLINE");
    device("OV-3", "SMOKE", "FIRE", null);
    device("OV-4", "DOOR", "ACCESS", "OFFLINE");
    device("OV-5", "METER", "ENERGY", "ONLINE");
    event(1, "FIRE", "NORMAL", "PENDING_NOTIFY", building, null);
    event(2, "FIRE", "IMPORTANT", "HANDLING", building, null);
    event(3, "SECURITY", "URGENT", "PENDING_ARCHIVE", building, null);
    event(4, "SECURITY", "URGENT", "ARCHIVED", building, null);
    event(5, "DEVICE", "URGENT", "HANDLING", null, null);

    JsonNode map = boss().call("GET", "/overview/map", null).data();
    assertThat(map.get("parkName").asString()).isNotBlank();
    JsonNode b = find(map, building);
    assertThat(b.get("mapX").asDouble()).isEqualTo(54.13);
    assertThat(b.get("openEventCount").asInt()).isEqualTo(3);
    assertThat(b.get("topLevel").asString()).isEqualTo("URGENT");
    assertThat(b.get("topLevelText").asString()).isEqualTo("紧急");
    assertThat(b.at("/byCategory/0/category").asString()).isEqualTo("SECURITY");
    assertThat(b.at("/byCategory/1/count").asInt()).isEqualTo(2);
    assertThat(b.at("/byCategory/1/topLevelText").asString()).isEqualTo("重要");
    assertThat(b.at("/camera/total").asInt()).isEqualTo(2);
    assertThat(b.at("/camera/onlineCount").asInt()).isEqualTo(1);
    assertThat(b.at("/fire/total").asInt()).isEqualTo(1);
    assertThat(b.at("/fire/onlineCount").isNull()).isTrue();
    assertThat(b.at("/door/onlineCount").asInt()).isZero(); // 上报过，现在全离线

    JsonNode none = find(map, empty);
    assertThat(none.get("mapX").isNull()).isTrue();
    assertThat(none.get("openEventCount").asInt()).isZero();
    assertThat(none.get("topLevel").isNull()).isTrue();
    assertThat(none.get("camera").isNull()).isTrue();
  }

  @Test
  void 权限_只看本人的人只数本人的事件() throws Exception {
    event(1, "FIRE", "URGENT", "HANDLING", building, "worker");
    addUser("worker", "MAINTAINER");
    event(2, "FIRE", "NORMAL", "HANDLING", building, "worker");
    event(3, "FIRE", "URGENT", "HANDLING", building, null);

    Client worker = new Client().login("worker", PASSWORD); // 有数字孪生，没有综合态势
    assertThat(worker.call("GET", "/overview/home", null).code()).isEqualTo(40301);
    JsonNode b = find(worker.call("GET", "/overview/map", null).data(), building);
    assertThat(b.get("openEventCount").asInt()).isEqualTo(1);
    assertThat(b.get("topLevel").asString()).isEqualTo("NORMAL");

    Client guard = new Client().login("guard", PASSWORD);
    for (String path : List.of("/overview/home", "/overview/map")) assertThat(guard.call("GET", path, null).code()).isEqualTo(40301);
    assertThat(new Client().call("GET", "/overview/map", null).code()).isEqualTo(40101);
  }
}
