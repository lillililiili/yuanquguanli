package com.hengyuan.park.m02asset;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.dhatim.fastexcel.Workbook;
import org.dhatim.fastexcel.Worksheet;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

/** 设备台账：查、增、改、停用、导入、导出、测点。 */
class DeviceTest extends ApiTestBase {
  @Autowired DeviceFacts facts;
  long building;
  long floor;
  long room;
  long gateway;

  @BeforeEach
  void space() {
    clean();
    building = db.queryForObject("INSERT INTO buildings (code, name, floor_count) VALUES ('DV1','台账测试楼',3) RETURNING id", Long.class);
    floor = db.queryForObject("INSERT INTO floors (building_id, floor_no, name) VALUES (?, 3, '3F') RETURNING id", Long.class, building);
    room = db.queryForObject("INSERT INTO rooms (floor_id, code, name) VALUES (?, '301', '会议室') RETURNING id", Long.class, floor);
    db.update("INSERT INTO rooms (floor_id, code, name) VALUES (?, '302', '会议室')", floor);
    gateway = db.queryForObject("INSERT INTO gateways (code, name, subsystem_id, secret_hash) "
        + "SELECT 'DV-GW', '台账网关', id, repeat('0', 64) FROM subsystems WHERE code = 'BA' RETURNING id", Long.class);
  }

  @AfterEach
  void clean() {
    String mine = " IN (SELECT id FROM devices WHERE asset_no LIKE 'DV-%')";
    db.update("DELETE FROM point_latest WHERE device_id" + mine);
    db.update("DELETE FROM device_states WHERE device_id" + mine);
    db.update("DELETE FROM device_points WHERE device_id" + mine);
    db.update("DELETE FROM device_locations WHERE device_id" + mine);
    db.update("DELETE FROM devices WHERE asset_no LIKE 'DV-%'");
    db.update("DELETE FROM gateways WHERE code = 'DV-GW'");
    db.update("DELETE FROM rooms WHERE floor_id IN (SELECT f.id FROM floors f JOIN buildings b ON b.id = f.building_id WHERE b.code = 'DV1')");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code = 'DV1')");
    db.update("DELETE FROM buildings WHERE code = 'DV1'");
  }

  Map<String, Object> body(String assetNo) {
    Map<String, Object> m = new HashMap<>(Map.of("assetNo", assetNo, "name", "会议室空调", "category", "AC", "subsystemCode", "BA",
        "buildingId", building, "floorId", floor, "roomId", room, "model", "KFR-72", "isKey", true, "controllable", true));
    m.put("commissionedOn", "2024-05-01");
    m.put("ratedParams", Map.of("制冷量", "7.2 kW"));
    return m;
  }

  JsonNode create(Client c, Map<String, Object> body) throws Exception {
    Reply r = c.call("POST", "/devices", body, "Idempotency-Key", key());
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  @Test
  void 新增_修改_停用_列表和导出跟着变() throws Exception {
    Client c = boss();
    String key = key();
    Reply first = c.call("POST", "/devices", body("DV-1"), "Idempotency-Key", key);
    assertThat(c.call("POST", "/devices", body("DV-1"), "Idempotency-Key", key).data().get("id")).isEqualTo(first.data().get("id"));
    String id = first.data().get("id").asString();
    assertThat(first.data().get("roomName").asString()).isEqualTo("会议室");
    assertThat(first.data().get("displayStatusText").asString()).isEqualTo("未知");
    assertThat(first.data().get("healthScore").isNull()).isTrue();
    assertThat(first.data().at("/ratedParams/制冷量").asString()).isEqualTo("7.2 kW");

    // 改到只有楼栋，清空型号；位置记录多一条，旧的有结束时间
    Map<String, Object> b = body("DV-1");
    b.keySet().removeAll(List.of("floorId", "roomId", "model", "ratedParams", "commissionedOn"));
    b.put("name", "大厅空调");
    JsonNode d = c.call("PUT", "/devices/" + id, b).data();
    assertThat(d.get("name").asString()).isEqualTo("大厅空调");
    for (String f : List.of("model", "roomName", "ratedParams", "commissionedOn")) assertThat(d.get(f).isNull()).as(f).isTrue();
    c.call("PUT", "/devices/" + id, b); // 没搬，不再记
    assertThat(db.queryForObject("SELECT count(*) || '/' || count(valid_to) FROM device_locations WHERE device_id = ?::bigint", String.class, id))
        .isEqualTo("2/1");

    create(c, body("DV-2"));
    String q = "?keyword=dv-&category=AC&subsystemCode=BA&buildingId=" + building + "&isKey=true&displayStatus=UNKNOWN&sort=-assetNo";
    JsonNode list = c.call("GET", "/devices" + q, null).data();
    assertThat(list.get("total").asInt()).isEqualTo(2);
    assertThat(list.at("/items/0/assetNo").asString()).isEqualTo("DV-2");
    assertThat(c.call("GET", "/devices?floorId=" + floor, null).data().get("total").asInt()).isEqualTo(1);
    try (ReadableWorkbook x = new ReadableWorkbook(new ByteArrayInputStream(c.raw("GET", "/devices/export" + q, null).body()))) {
      var rows = x.getFirstSheet().read();
      assertThat(rows).hasSize(3);
      assertThat(rows.get(1).getCellText(0)).isEqualTo("DV-2");
      assertThat(rows.get(1).getCellText(3)).isEqualTo("空调末端");
    }

    assertThat(c.call("DELETE", "/devices/" + id, null).code()).isZero();
    assertThat(c.call("GET", "/devices/" + id, null).code()).isEqualTo(40401);
    assertThat(c.call("DELETE", "/devices/" + id, null).code()).isEqualTo(40401);
    assertThat(c.call("GET", "/devices" + q, null).data().get("total").asInt()).isEqualTo(1);
    create(c, body("DV-1")); // 停用的编号可以再用
  }

  @Test
  void 填错的说清是哪一项() throws Exception {
    Client c = boss();
    create(c, body("DV-1"));
    Map<String, Object> same = body("DV-1");
    Reply r = c.call("POST", "/devices", same, "Idempotency-Key", key());
    assertThat(r.code()).isEqualTo(40903);
    assertThat(r.data().at("/fieldErrors/assetNo").asString()).isEqualTo("资产编号已存在");

    Map<String, Object> place = body("DV-3");
    place.remove("floorId"); // 有房间没楼层
    assertThat(c.call("POST", "/devices", place, "Idempotency-Key", key()).data().at("/fieldErrors/buildingId").asString()).contains("位置");

    Map<String, Object> power = body("DV-3");
    power.putAll(Map.of("category", "CABINET", "subsystemCode", "POWER"));
    assertThat(c.call("POST", "/devices", power, "Idempotency-Key", key()).data().at("/fieldErrors/controllable").asString())
        .isEqualTo("供配电设备只能看，不能远程控制");
    power.put("category", "PCS");
    create(c, power);
  }

  @Test
  void 测点整批保存_可以互换代码和地址_范围外的算读数偏离() throws Exception {
    Client c = boss();
    String id = create(c, body("DV-1")).get("id").asString();
    String path = "/devices/" + id + "/points";
    Map<String, Object> a = point("temp_c", "温度", "A1", 28);
    Map<String, Object> b = point("set_c", "设定", "A2", null);
    JsonNode saved = c.call("PUT", path, Map.of("points", List.of(a, b))).data();
    assertThat(saved.size()).isEqualTo(2);
    assertThat(saved.at("/0/scale").asDouble()).isEqualTo(1);
    assertThat(saved.at("/0/sampleSeconds").asInt()).isEqualTo(60);
    String pointA = saved.at("/0/id").asString();
    a.putAll(Map.of("id", pointA, "sourceAddress", "A2", "code", "set_c"));
    b.putAll(Map.of("id", saved.at("/1/id").asString(), "sourceAddress", "A1", "code", "temp_c"));
    saved = c.call("PUT", path, Map.of("points", List.of(a, b))).data();
    assertThat(saved.at("/0/id").asString()).isEqualTo(pointA);
    assertThat(saved.at("/0/sourceAddress").asString()).isEqualTo("A2");

    // 设备在线、数值超上限才算偏离
    int before = c.call("GET", "/devices/stats", null).data().get("keyAbnormal").asInt();
    db.update("INSERT INTO point_latest (point_id, device_id, value_num, quality, collected_at, received_at) VALUES (?::bigint, ?::bigint, 28.01, 'GOOD', now(), now())", pointA, id);
    assertThat(c.call("GET", "/devices/stats", null).data().get("keyAbnormal").asInt()).isEqualTo(before);
    db.update("INSERT INTO device_states (device_id, connection, display_status) VALUES (?::bigint, 'ONLINE', 'ONLINE')", id);
    assertThat(c.call("GET", "/devices/stats", null).data().get("keyAbnormal").asInt()).isEqualTo(before + 1);
    assertThat(c.call("GET", "/devices/key", null).data().valueStream().filter(k -> k.get("id").asString().equals(id)).findFirst()
        .orElseThrow().get("abnormalCount").asInt()).isEqualTo(1);

    int sum = c.call("GET", "/devices/stats/by-category", null).data().valueStream().mapToInt(x -> x.get("total").asInt()).sum();
    assertThat(sum).isEqualTo(c.call("GET", "/devices/stats", null).data().get("total").asInt());

    // 别的设备用同一个地址不行；停用后地址让出来
    String other = create(c, body("DV-2")).get("id").asString();
    Map<String, Object> clash = Map.of("points", List.of(point("x", "x", "A2", null)));
    assertThat(c.call("PUT", "/devices/" + other + "/points", clash).data().at("/fieldErrors/points[0].sourceAddress").asString()).contains("已被");
    c.call("DELETE", "/devices/" + id, null);
    assertThat(c.call("PUT", "/devices/" + other + "/points", clash).code()).isZero();
    assertThat(c.call("PUT", "/devices/" + other + "/points", Map.of("points", List.of())).data().size()).isZero();
  }

  Map<String, Object> point(String code, String name, String address, Integer max) {
    Map<String, Object> m = new HashMap<>(Map.of("code", code, "name", name, "gatewayId", gateway, "sourceAddress", address));
    m.put("normalMax", max);
    return m;
  }

  @Test
  void 测点填错的说清第几行() throws Exception {
    Client c = boss();
    String path = "/devices/" + create(c, body("DV-1")).get("id").asString() + "/points";
    Map<String, Object> p = point("temp_c", "温度", "A1", 10);
    p.put("normalMin", 20);
    assertThat(c.call("PUT", path, Map.of("points", List.of(p))).data().at("/fieldErrors/points[0].normalMax").asString()).contains("上限");
    p = point("1温度", "温度", "A1", 10);
    assertThat(c.call("PUT", path, Map.of("points", List.of(p))).data().at("/fieldErrors/points[0].code").asString()).contains("字母开头");
    p = point("temp_c", "温度", "A1", 10);
    p.remove("gatewayId");
    assertThat(c.call("PUT", path, Map.of("points", List.of(p))).data().at("/fieldErrors/points[0].gatewayId").asString()).contains("网关");
    p = point("temp_c", "温度", "A1", 10);
    p.put("id", 999999999);
    assertThat(c.call("PUT", path, Map.of("points", List.of(p))).code()).isEqualTo(40901);
  }

  @Test
  void 导入先检查_有错整批不写_没错一起写() throws Exception {
    Client c = boss();
    create(c, body("DV-1"));
    List<String> head = List.of("资产编号", "名称", "类型", "子系统", "楼栋", "楼层", "房间", "投运日期", "重点设备");
    byte[] bad = excel(List.of(head,
        List.of("DV-10", "风机", "风机", "楼宇自控", "台账测试楼", "3F", "301", "2024-05-01", "是"),
        List.of("DV-1", "", "飞机", "楼宇自控", "台账测试楼", "9F", "", "去年", "对")));
    JsonNode r = upload(c, bad, false).data();
    assertThat(r.get("totalCount").asInt()).isEqualTo(2);
    assertThat(r.get("okCount").asInt()).isEqualTo(1);
    assertThat(r.get("errors").valueStream().map(e -> e.get("row").asInt() + e.get("field").asString()).toList())
        .containsExactlyInAnyOrder("3资产编号", "3名称", "3类型", "3楼层", "3投运日期", "3重点设备");
    assertThat(db.queryForObject("SELECT count(*) FROM devices WHERE asset_no = 'DV-10'", Integer.class)).isZero();

    byte[] good = excel(List.of(head,
        List.of("DV-10", "风机", "风机", "楼宇自控", "台账测试楼", "3F", "301", "2024-05-01", "是"),
        List.of("DV-11", "摄像机", "摄像机", "安防", "DV1", "", "", "", "")));
    assertThat(upload(c, good, true).data().get("okCount").asInt()).isEqualTo(2);
    assertThat(db.queryForObject("SELECT count(*) FROM devices WHERE asset_no = 'DV-10'", Integer.class)).isZero();
    assertThat(upload(c, good, false).data().get("errors").size()).isZero();
    assertThat(db.queryForObject("SELECT count(*) FROM device_locations l JOIN devices d ON d.id = l.device_id WHERE d.asset_no LIKE 'DV-1_' AND l.building_id = ?",
        Integer.class, building)).isEqualTo(2);
    assertThat(c.call("GET", "/devices?keyword=DV-10", null).data().at("/items/0/commissionedOn").asString()).isEqualTo("2024-05-01");

    assertThat(upload(c, excel(List.of(List.of("名称"), List.of("x"))), true).data().at("/fieldErrors/file").asString()).contains("资产编号");
    assertThat(upload(c, "不是表格".getBytes(StandardCharsets.UTF_8), true).data().at("/fieldErrors/file").asString()).contains("打不开");
    // 模板自己能读，列名对得上
    try (ReadableWorkbook x = new ReadableWorkbook(new ByteArrayInputStream(c.raw("GET", "/devices/import-template", null).body()))) {
      assertThat(x.getFirstSheet().read().getFirst().getCellText(0)).isEqualTo("资产编号");
    }
  }

  static byte[] excel(List<List<String>> rows) throws Exception {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (Workbook book = new Workbook(out, "t", "1.0")) {
      Worksheet s = book.newWorksheet("设备");
      for (int r = 0; r < rows.size(); r++)
        for (int c = 0; c < rows.get(r).size(); c++) if (!rows.get(r).get(c).isEmpty()) s.value(r, c, rows.get(r).get(c));
    }
    return out.toByteArray();
  }

  Reply upload(Client c, byte[] body, boolean dryRun) throws Exception {
    byte[] head = "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.xlsx\"\r\n\r\n".getBytes(StandardCharsets.UTF_8);
    byte[] tail = "\r\n--b--\r\n".getBytes(StandardCharsets.UTF_8);
    byte[] all = ByteBuffer.allocate(head.length + body.length + tail.length).put(head).put(body).put(tail).array();
    return c.call("POST", "/devices/import?dryRun=" + dryRun, all, "Content-Type", "multipart/form-data; boundary=b");
  }

  @Test
  void 助手只拿得到今天的设备现状() throws Exception {
    create(boss(), body("DV-1"));
    LocalDate today = LocalDate.now(ZoneId.of("Asia/Shanghai"));
    assertThat((Integer) facts.facts(today, null).getFirst().data().get("设备总数 台")).isPositive();
    assertThat(facts.facts(today.minusDays(1), null)).isEmpty();
  }

  @Test
  void 没权限的看不到也改不了() throws Exception {
    Client c = boss();
    String id = create(c, body("DV-1")).get("id").asString();
    Client viewer = new Client().login("viewer", PASSWORD);
    addUser("fixer", "MAINTAINER");
    Client fixer = new Client().login("fixer", PASSWORD);
    assertThat(fixer.call("GET", "/devices/" + id, null).code()).isZero();
    for (Client x : List.of(viewer, fixer)) {
      assertThat(x.call("POST", "/devices", body("DV-9"), "Idempotency-Key", key()).code()).isEqualTo(40301);
      assertThat(x.call("PUT", "/devices/" + id, body("DV-9")).code()).isEqualTo(40301);
      assertThat(x.call("DELETE", "/devices/" + id, null).code()).isEqualTo(40301);
      assertThat(x.call("GET", "/devices/" + id + "/points", null).code()).isEqualTo(40301);
      assertThat(upload(x, new byte[] {1}, true).code()).isEqualTo(40301);
    }
  }
}
