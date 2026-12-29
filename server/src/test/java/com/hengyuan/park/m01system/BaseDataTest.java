package com.hengyuan.park.m01system;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.dhatim.fastexcel.Workbook;
import org.dhatim.fastexcel.Worksheet;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Sheet;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/** 基础资料：一个 Excel 导进空库，再下载再上传没有变化；有错整批不写。 */
class BaseDataTest extends ApiTestBase {
  @BeforeEach
  @AfterEach
  void clean() {
    String mine = " IN (SELECT id FROM devices WHERE asset_no LIKE 'BD-%')";
    db.update("DELETE FROM power_point_maps WHERE node_id IN (SELECT id FROM power_nodes WHERE code LIKE 'BD-%')");
    db.update("DELETE FROM power_links WHERE from_node_id IN (SELECT id FROM power_nodes WHERE code LIKE 'BD-%')");
    db.update("DELETE FROM power_nodes WHERE code LIKE 'BD-%'");
    db.update("DELETE FROM perimeter_zones WHERE code LIKE 'BD-%'");
    db.update("DELETE FROM camera_algorithms WHERE camera_id IN (SELECT id FROM cameras WHERE device_id" + mine + ")");
    db.update("DELETE FROM cameras WHERE device_id" + mine);
    db.update("DELETE FROM parking_sessions WHERE plate_no = '鲁BD0001'");
    db.update("DELETE FROM parking_spaces WHERE space_no LIKE 'BD-%'");
    db.update("DELETE FROM vehicles WHERE plate_no LIKE '鲁BD%'");
    db.update("DELETE FROM people WHERE person_no LIKE 'BD-%'");
    db.update("DELETE FROM gates WHERE code LIKE 'BD-%'");
    db.update("UPDATE energy_meters SET parent_meter_id = NULL WHERE meter_no LIKE 'BD-%'");
    db.update("DELETE FROM energy_meters WHERE meter_no LIKE 'BD-%'");
    for (String t : List.of("point_latest", "device_states", "device_points", "device_locations")) db.update("DELETE FROM " + t + " WHERE device_id" + mine);
    db.update("DELETE FROM devices WHERE asset_no LIKE 'BD-%'");
    db.update("DELETE FROM gateways WHERE code = 'BD-GW'");
    db.update("DELETE FROM rooms WHERE floor_id IN (SELECT f.id FROM floors f JOIN buildings b ON b.id = f.building_id WHERE b.code LIKE 'BD%')");
    db.update("DELETE FROM floors WHERE building_id IN (SELECT id FROM buildings WHERE code LIKE 'BD%')");
    db.update("DELETE FROM buildings WHERE code LIKE 'BD%'");
  }

  private static List<List<Object>> rows(Object... lines) {
    List<List<Object>> out = new ArrayList<>();
    for (Object l : lines) out.add(List.of(((String) l).split("\\|", -1)));
    return out;
  }

  private static Map<String, List<List<Object>>> spaces() {
    Map<String, List<List<Object>>> m = new LinkedHashMap<>();
    m.put("楼栋", rows("编号|名称|用途|面积|图上横向位置 %|图上纵向位置 %", "BD1|资料测试楼||1200.5|54.13|20", "BD2|空楼||||"));
    m.put("楼层", rows("楼栋|层号|名称", "BD1|B1|负一层", "BD1|3F|3F"));
    m.put("房间", rows("楼栋|楼层|房间号|名称", "BD1|3F|301|会议室"));
    return m;
  }

  /** 设备和网关在别的页面录，这里直接写库。 */
  private void devices() {
    // 装库时就有，安防的测试会清掉
    db.update("INSERT INTO ai_algorithms (code, name, threshold, enabled) VALUES ('SMOKE_FIRE', '烟火识别', 0.80, false) ON CONFLICT (code) DO NOTHING");
    db.update("INSERT INTO gateways (code, name, subsystem_id, secret_hash) SELECT 'BD-GW', '资料网关', id, repeat('0', 64) FROM subsystems WHERE code = 'POWER'");
    for (String[] d : new String[][] {{"BD-EM", "METER", "POWER"}, {"BD-CAM", "CAMERA", "SECURITY"}, {"BD-PZ", "PERIMETER", "SECURITY"}}) {
      db.update("INSERT INTO devices (asset_no, point_code, name, category, subsystem_id) SELECT ?, ?, ?, ?, id FROM subsystems WHERE code = ?",
          d[0], d[0], d[0], d[1], d[2]);
    }
  }

  private static Map<String, List<List<Object>>> rest() {
    Map<String, List<List<Object>>> m = new LinkedHashMap<>();
    m.put("测点", rows("设备点位编号|测点编号|名称|单位|网关|对方地址|倍率|采集间隔（秒）|正常下限|正常上限",
        "BD-EM|bd_kwh|累计电量|kWh|BD-GW|A1|||0|", "BD-EM|bd_kw|功率|kW|BD-GW|A2|0.001|5|0|99.5",
        "BD-EM|bd_kwh2|另一路电量|kWh|BD-GW|A3||||"));
    m.put("电表", rows("编号|名称|设备点位编号|测点编号|上级电表|范围|分项|楼栋|楼层|倍率",
        "BD-M2|三楼|BD-EM|bd_kwh2|BD-M1|楼层||BD1|3|", "BD-M1|资料楼总表|BD-EM|bd_kwh||楼栋||BD1||40"));
    m.put("账号", rows("账号|姓名|角色|初始密码", "bd.user|资料员|只读用户|First-pass-2026"));
    m.put("出入口", rows("编号|名称|类型", "BD-G|资料门|人员"));
    m.put("人员", rows("工号|姓名|部门|电话|类型|平台账号", "BD-P1|测试甲|工程部|13900000009|员工|bd.user"));
    m.put("车辆", rows("车牌|工号|类型", "鲁bd0001|BD-P1|员工车"));
    m.put("车位", rows("车位号|区|有充电桩|用途", "BD-S1|Z|是|员工长期"));
    m.put("防区", rows("编号|名称|探测器点位编号|摄像机点位编号", "BD-Z|北墙|BD-PZ|BD-CAM"));
    m.put("摄像机识别", rows("摄像机点位编号|识别种类", "BD-CAM|烟火识别"));
    m.put("接线图元件", rows("编号|名称|类型|设备点位编号|电压等级|额定容量|横坐标|纵坐标", "BD-N1|总进线|进线|BD-EM|10kV||100|20",
        "BD-N2|变压器|变压器|||1250|100|80.5"));
    m.put("接线图连线", rows("从元件|到元件", "BD-N1|BD-N2"));
    m.put("元件读数", rows("元件|量|设备点位编号|测点编号", "BD-N1|有功功率 kW|BD-EM|bd_kw"));
    return m;
  }

  static byte[] book(Map<String, List<List<Object>>> sheets) throws Exception {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (Workbook book = new Workbook(out, "t", "1.0")) {
      sheets.forEach((name, rows) -> {
        Worksheet s = book.newWorksheet(name);
        for (int r = 0; r < rows.size(); r++) {
          for (int c = 0; c < rows.get(r).size(); c++) if (!rows.get(r).get(c).equals("")) s.value(r, c, (String) rows.get(r).get(c));
        }
      });
    }
    return out.toByteArray();
  }

  private Reply send(Client c, byte[] body, boolean dryRun) throws Exception {
    byte[] head = "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.xlsx\"\r\n\r\n".getBytes(StandardCharsets.UTF_8);
    byte[] tail = "\r\n--b--\r\n".getBytes(StandardCharsets.UTF_8);
    byte[] all = ByteBuffer.allocate(head.length + body.length + tail.length).put(head).put(body).put(tail).array();
    return c.call("POST", "/base-data/import?dryRun=" + dryRun, all, "Content-Type", "multipart/form-data; boundary=b");
  }

  private static JsonNode ok(Reply r) {
    assertThat(r.code()).as(r.toString()).isZero();
    assertThat(r.data().get("errorCount").asInt()).as(r.toString()).isZero();
    return r.data();
  }

  private static List<String> errors(Reply r) {
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data().get("errors").valueStream().map(e -> e.get("sheet").asString() + e.get("row").asInt() + e.get("field").asString() + "："
        + e.get("message").asString()).toList();
  }

  private int count(String sql) {
    return db.queryForObject("SELECT count(*) FROM " + sql, Integer.class);
  }

  @Test
  void 导进空库_再下载再上传没有变化() throws Exception {
    Client c = boss();
    JsonNode dry = ok(send(c, book(spaces()), true));
    assertThat(dry.at("/sheets/0/added").asInt()).isEqualTo(2);
    assertThat(count("buildings WHERE code LIKE 'BD%'")).isZero(); // 只检查不写
    ok(send(c, book(spaces()), false));
    assertThat(db.queryForObject("SELECT floor_count || '/' || map_x FROM buildings WHERE code = 'BD1'", String.class)).isEqualTo("2/54.130");
    devices();
    ok(send(c, book(rest()), true));
    JsonNode r = ok(send(c, book(rest()), false));
    assertThat(r.get("sheets").valueStream().mapToInt(s -> s.get("added").asInt()).sum()).isEqualTo(16);
    assertThat(db.queryForObject("SELECT detail FROM operation_logs WHERE action = '导入基础资料' ORDER BY id DESC LIMIT 1", String.class))
        .contains("测点 新增 3").contains("元件读数 新增 1");
    assertThat(count("energy_meters m JOIN energy_meters u ON u.id = m.parent_meter_id WHERE m.meter_no = 'BD-M2' AND u.meter_no = 'BD-M1'")).isEqualTo(1);
    // 新账号能登录，要先改密码
    assertThat(new Client().login("bd.user", "First-pass-2026").call("GET", "/devices", null).code()).isEqualTo(40302);

    byte[] file = c.raw("GET", "/base-data/export", null).body();
    try (ReadableWorkbook x = new ReadableWorkbook(new ByteArrayInputStream(file))) {
      assertThat(x.getSheets().map(Sheet::getName).toList()).startsWith("怎么填", "楼栋", "楼层", "房间", "测点").endsWith("元件读数");
    }
    JsonNode again = ok(send(c, file, false));
    assertThat(again.get("sheets").size()).isEqualTo(15);
    for (JsonNode s : again.get("sheets")) {
      assertThat(s.get("added").asInt() + s.get("changed").asInt() + s.get("stopped").asInt()).as(s.toString()).isZero();
    }
  }

  @Test
  void 有一行错就整批不写_说清哪张表第几行哪一列() throws Exception {
    Client c = boss();
    Map<String, List<List<Object>>> m = spaces();
    m.put("房间", rows("楼栋|楼层|房间号|名称", "BD1|3|301|会议室", "BD1|9|901|不存在", "BD1|3|301|重复", "BD1|三楼||没有号"));
    m.put("车位", rows("车位号|区|有充电桩|用途", "BD-S1|Z|有|普通", "BD-S2||是|随便"));
    assertThat(errors(send(c, book(m), false))).anySatisfy(e -> assertThat(e).startsWith("房间3楼层：“楼层”表里没有"))
        .contains("房间4楼栋：和第 2 行重复", "房间5房间号：没填").anySatisfy(e -> assertThat(e).startsWith("房间5楼层："))
        .anySatisfy(e -> assertThat(e).startsWith("车位2有充电桩：")).contains("车位3区：没填")
        .anySatisfy(e -> assertThat(e).startsWith("车位3用途：")).hasSize(7);
    assertThat(count("buildings WHERE code LIKE 'BD%'") + count("parking_spaces WHERE space_no LIKE 'BD-%'")).isZero();

    assertThat(errors(send(c, book(Map.of("楼栋", rows("编号|名子", "BD1|x"))), true)))
        .containsExactlyInAnyOrder("楼栋1名子：没有这一列", "楼栋1名称：缺少这一列");
    assertThat(errors(send(c, book(Map.of("大楼", rows("编号|名称", "BD1|x"))), true)).getFirst()).startsWith("大楼1工作表：");
    assertThat(send(c, "不是表格".getBytes(StandardCharsets.UTF_8), true).data().at("/fieldErrors/file").asString()).isNotBlank();
  }

  @Test
  void 改一行只动一行_还被占着的不能停用() throws Exception {
    Client c = boss();
    ok(send(c, book(spaces()), false));
    devices();
    ok(send(c, book(rest()), false));
    db.update("INSERT INTO parking_sessions (space_id, plate_no, entered_at) SELECT id, '鲁BD0001', now() FROM parking_spaces WHERE space_no = 'BD-S1'");
    Map<String, List<List<Object>>> m = new LinkedHashMap<>();
    m.put("楼栋", rows("编号|停用", "BD1|是"));
    m.put("楼层", rows("楼栋|层号|停用", "BD1|3|是"));
    m.put("人员", rows("工号|停用", "BD-P1|是"));
    m.put("车位", rows("车位号|停用", "BD-S1|是"));
    m.put("接线图元件", rows("编号|停用", "BD-N1|是"));
    m.put("电表", rows("编号|停用", "BD-M1|是"));
    assertThat(send(c, book(m), true).data().get("errorCount").asInt()).isPositive(); // 缺必填列也说清
    m.put("楼栋", rows("编号|名称|停用", "BD1|资料测试楼|是"));
    m.put("楼层", rows("楼栋|层号|名称|停用", "BD1|3|3F|是"));
    m.put("人员", rows("工号|姓名|类型|停用", "BD-P1|测试甲|员工|是"));
    m.put("车位", rows("车位号|区|用途|停用", "BD-S1|Z|员工长期|是"));
    m.put("接线图元件", rows("编号|名称|类型|横坐标|纵坐标|停用", "BD-N1|总进线|进线|100|20|是"));
    m.remove("电表");
    assertThat(errors(send(c, book(m), false))).containsExactlyInAnyOrder("楼栋2停用：还有 2 层，先停用楼层", "楼层2停用：还有 1 间房，先停用房间",
        "人员2停用：名下还有车 鲁BD0001，先停用车辆或换车主", "车位2停用：停着 鲁BD0001，车走了再停用", "接线图元件2停用：还连着 1 条线，先停用连线");

    // 整栋一起停：房间、楼层、楼栋写在同一个文件里
    db.update("DELETE FROM energy_meters WHERE meter_no LIKE 'BD-%'");
    Map<String, List<List<Object>>> all = new LinkedHashMap<>();
    all.put("楼栋", rows("编号|名称|停用", "BD1|资料测试楼|是", "BD2|改名的楼|"));
    all.put("楼层", rows("楼栋|层号|名称|停用", "BD1|3|3F|是", "BD1|-1|负一层|是"));
    all.put("房间", rows("楼栋|楼层|房间号|名称|停用", "BD1|3|301|会议室|是"));
    JsonNode r = ok(send(c, book(all), false));
    assertThat(r.at("/sheets/0/changed").asInt()).isEqualTo(1);
    assertThat(r.at("/sheets/0/stopped").asInt()).isEqualTo(1);
    assertThat(count("buildings WHERE code LIKE 'BD%' AND deleted_at IS NULL AND name = '改名的楼'")).isEqualTo(1);
    // 没有“电话”这一列就不动电话；只改一个测点，其他测点还在
    ok(send(c, book(Map.of("人员", rows("工号|姓名|类型", "BD-P1|改名|员工"),
        "测点", rows("设备点位编号|测点编号|名称", "BD-EM|bd_kw|总功率"))), false));
    assertThat(db.queryForObject("SELECT phone FROM people WHERE person_no = 'BD-P1' AND name = '改名'", String.class)).isEqualTo("13900000009");
    assertThat(count("device_points p JOIN devices d ON d.id = p.device_id WHERE d.asset_no = 'BD-EM' AND p.deleted_at IS NULL")).isEqualTo(3);
  }

  @Test
  void 没权限进不去_没有导出权限的看不到电话() throws Exception {
    Client g = new Client().login("guard", PASSWORD);
    assertThat(g.call("GET", "/base-data", null).http()).isEqualTo(403);
    assertThat(g.raw("GET", "/base-data/export", null).statusCode()).isEqualTo(403);
    assertThat(send(g, book(spaces()), true).http()).isEqualTo(403);
    assertThat(boss().call("GET", "/base-data", null).data().size()).isEqualTo(15);

    db.update("INSERT INTO role_permissions (role_id, permission_code) SELECT id, 'system:manage' FROM roles WHERE code = 'SECURITY_GUARD' ON CONFLICT DO NOTHING");
    try {
      byte[] file = new Client().login("guard", PASSWORD).raw("GET", "/base-data/export", null).body();
      try (ReadableWorkbook x = new ReadableWorkbook(new ByteArrayInputStream(file))) {
        for (String s : List.of("人员", "账号")) {
          List<String> head = x.findSheet(s).orElseThrow().read().getFirst().stream().map(v -> v.getText()).toList();
          assertThat(head).contains("姓名").doesNotContain("电话");
        }
      }
    } finally {
      db.update("DELETE FROM role_permissions WHERE permission_code = 'system:manage' AND role_id = (SELECT id FROM roles WHERE code = 'SECURITY_GUARD')");
    }
  }
}
