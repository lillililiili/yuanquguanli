package com.hengyuan.park.m02asset;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** 楼栋、楼层、房间查询和 v_device_state。 */
class SpaceTest extends ApiTestBase {
  long building;
  long floor;
  long room;
  long device;

  @BeforeEach
  void space() {
    clean();
    building = db.queryForObject("INSERT INTO buildings (code, name, floor_count, area_m2, usage_type) "
        + "VALUES ('SP1','空间测试楼',2,100.5,'OFFICE') RETURNING id", Long.class);
    db.update("INSERT INTO floors (building_id, floor_no, name) VALUES (?, 2, '2F')", building);
    floor = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?, 1, '1F') RETURNING id", Long.class, building);
    room = db.queryForObject("INSERT INTO rooms (floor_id, code, name, polygon) VALUES (?, '101', '会议室', '[[0,0],[9,0],[9,9]]') RETURNING id",
        Long.class, floor);
    device = db.queryForObject("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id, room_id) "
        + "SELECT 'SP1-AC-001', '空调', 'AC', id, ?, ?, ? FROM subsystems WHERE code = 'BA' RETURNING id", Long.class, building, floor, room);
    db.update("INSERT INTO devices (asset_no, name, category, subsystem_id, building_id, floor_id, deleted_at) "
        + "SELECT 'SP1-AC-002', '拆掉的空调', 'AC', id, ?, ?, now() FROM subsystems WHERE code = 'BA'", building, floor);
  }

  @AfterEach
  void clean() {
    db.update("DELETE FROM devices WHERE asset_no LIKE 'SP1-%'");
    db.update("DELETE FROM rooms WHERE floor_id IN (SELECT f.id FROM floors f JOIN buildings b ON b.id = f.building_id WHERE b.code = 'SP1')");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code = 'SP1')");
    db.update("DELETE FROM buildings WHERE code = 'SP1'");
  }

  @Test
  void 楼栋_楼层_房间_设备一层层查得到() throws Exception {
    Client c = boss();
    JsonNode list = c.call("GET", "/buildings", null).data();
    assertThat(list.valueStream().filter(b -> b.get("code").asString().equals("SP1")).findFirst().orElseThrow()
        .get("usageTypeText").asString()).isEqualTo("办公");

    JsonNode b = c.call("GET", "/buildings/" + building, null).data();
    assertThat(b.at("/floors/0/name").asString()).isEqualTo("2F");
    assertThat(b.at("/floors/0/deviceCount").asInt()).isZero();
    assertThat(b.at("/floors/1/deviceCount").asInt()).isEqualTo(1); // 删掉的不算

    JsonNode f = c.call("GET", "/floors/" + floor, null).data();
    assertThat(f.get("buildingName").asString()).isEqualTo("空间测试楼");
    assertThat(f.get("planUrl").isNull()).isTrue();
    assertThat(f.at("/rooms/0/polygon/1/0").asInt()).isEqualTo(9);
    assertThat(f.get("devices").size()).isEqualTo(1);
    assertThat(f.at("/devices/0/roomId").asString()).isEqualTo(String.valueOf(room));
    assertThat(f.at("/devices/0/categoryText").asString()).isEqualTo("空调末端");
    assertThat(f.at("/devices/0/displayStatusText").asString()).isEqualTo("未知");
    assertThat(c.call("GET", "/floors/999999", null).code()).isEqualTo(40401);
  }

  @Test
  void 楼栋和楼层数得出离线设备和没归档的事件() throws Exception {
    db.update("INSERT INTO device_states (device_id, connection, display_status) VALUES (?, 'OFFLINE', 'OFFLINE')", device);
    String insert = "INSERT INTO events (event_no, title, category, level, status, source, device_id, building_id, floor_id, room_id, occurred_at, "
        + "dedup_key, archived_at, close_type) VALUES (?, ?, 'DEVICE', ?, ?, 'MANUAL', ?, ?, ?, ?, now(), gen_random_uuid()::text, %s)";
    try {
      db.update(insert.formatted("NULL, NULL"), "SP1-1", "空调不制热", "NORMAL", "PENDING_ANALYSIS", device, building, floor, room);
      db.update(insert.formatted("NULL, NULL"), "SP1-2", "走廊漏水", "URGENT", "PENDING_ANALYSIS", null, building, floor, null);
      db.update(insert.formatted("now(), 'HANDLED'"), "SP1-3", "以前的", "URGENT", "ARCHIVED", device, building, floor, room);
      Client c = boss();
      JsonNode mine = c.call("GET", "/buildings/status", null).data().get("items").valueStream()
          .filter(b -> b.get("buildingId").asString().equals(String.valueOf(building))).findFirst().orElseThrow();
      assertThat(mine.get("deviceCount").asInt()).isEqualTo(1);
      assertThat(mine.get("offlineCount").asInt()).isEqualTo(1);
      assertThat(mine.get("openEventCount").asInt()).isEqualTo(2);
      assertThat(mine.get("topLevelText").asString()).isEqualTo("紧急");

      JsonNode b = c.call("GET", "/buildings/" + building, null).data();
      assertThat(b.get("offlineCount").asInt()).isEqualTo(1);
      assertThat(b.at("/floors/0/openEventCount").asInt()).isZero();
      assertThat(b.at("/floors/0/topLevel").isNull()).isTrue();
      assertThat(b.at("/floors/1/openEventCount").asInt()).isEqualTo(2);
      assertThat(b.at("/floors/1/offlineCount").asInt()).isEqualTo(1);
      assertThat(b.at("/events/0/title").asString()).isEqualTo("走廊漏水"); // 急的在前

      JsonNode f = c.call("GET", "/floors/" + floor, null).data();
      assertThat(f.get("events").size()).isEqualTo(2);
      assertThat(f.at("/events/1/deviceId").asString()).isEqualTo(String.valueOf(device));
    } finally {
      db.update("DELETE FROM events WHERE event_no LIKE 'SP1-%'");
      db.update("DELETE FROM device_states WHERE device_id = ?", device);
    }
  }

  @Test
  void 没有孪生权限只能查楼栋名单() throws Exception {
    Client c = new Client().login("viewer", PASSWORD);
    assertThat(c.call("GET", "/buildings", null).code()).isZero();
    assertThat(c.call("GET", "/buildings/" + building, null).code()).isEqualTo(40301);
    assertThat(c.call("GET", "/floors/" + floor, null).code()).isEqualTo(40301);
  }

  @Test
  void 视图里没上报过的设备是未知_有状态的照实显示() {
    String sql = "SELECT display_status || '/' || room_name FROM v_device_state WHERE device_id = ?";
    assertThat(db.queryForObject(sql, String.class, device)).isEqualTo("UNKNOWN/会议室");
    db.update("INSERT INTO device_states (device_id, connection, display_status) VALUES (?, 'ONLINE', 'ALARM')", device);
    assertThat(db.queryForObject(sql, String.class, device)).isEqualTo("ALARM/会议室");
    db.update("DELETE FROM device_states WHERE device_id = ?", device);
    assertThat(db.queryForObject("SELECT count(*) FROM v_device_state WHERE asset_no = 'SP1-AC-002'", Integer.class)).isZero();
  }
}
