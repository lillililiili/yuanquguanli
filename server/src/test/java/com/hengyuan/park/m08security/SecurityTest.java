package com.hengyuan.park.m08security;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.common.contract.RecognitionReceived;
import com.hengyuan.park.common.file.FileService;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/** M08 安防：摄像机登记、看视频、抓拍、算法、识别结果、周界报警、统计、权限。视频服务用一个假的 HTTP 服务顶替。 */
class SecurityTest extends ApiTestBase {
  static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 1, 2, 3};
  static volatile String streams = "";
  static volatile String snapUrl;
  static volatile boolean snapOk = true;
  static HttpServer zlm;

  @DynamicPropertySource
  static void video(DynamicPropertyRegistry r) throws Exception {
    zlm = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    zlm.createContext("/index/api/", x -> {
      Map<String, String> q = new HashMap<>();
      for (String p : x.getRequestURI().getQuery().split("&")) q.put(p.split("=", 2)[0], p.split("=", 2)[1]);
      boolean snap = x.getRequestURI().getPath().endsWith("getSnap");
      byte[] body;
      if (!"test-secret".equals(q.get("secret"))) body = "{\"code\":-100}".getBytes(StandardCharsets.UTF_8);
      else if (snap) {
        snapUrl = q.get("url");
        body = JPEG;
      } else body = ("{\"code\":0,\"data\":[" + streams + "]}").getBytes(StandardCharsets.UTF_8);
      x.getResponseHeaders().set("Content-Type", snap && snapOk ? "image/jpeg" : "application/json");
      x.sendResponseHeaders(200, body.length);
      x.getResponseBody().write(body);
      x.close();
    });
    zlm.start();
    r.add("park.video.api-url", () -> "http://127.0.0.1:" + zlm.getAddress().getPort());
    r.add("park.video.secret", () -> "test-secret");
    r.add("park.video.public-url", () -> "ws://video.test/");
  }

  @AfterAll
  static void stopVideo() {
    zlm.stop(0);
  }

  @Autowired ApplicationEventPublisher events;
  @Autowired CameraRegistry registry;
  @Autowired FileService files;
  @Autowired SecurityFacts facts;
  Client boss;
  Client guard;
  long cam1;
  long cam2;
  long fence;

  @BeforeEach
  void data() throws Exception {
    for (String t : List.of("video_view_logs", "recognition_records", "perimeter_zones", "camera_algorithms", "cameras", "ai_algorithms")) {
      db.update("DELETE FROM " + t);
    }
    // 事件和台账归别的模块，只清这里报出来的
    db.update("UPDATE alarm_signals SET event_id = NULL WHERE source IN ('M08','PERIMETER')");
    db.update("DELETE FROM alarm_signals WHERE source IN ('M08','PERIMETER')");
    for (String t : List.of("event_timelines", "event_linkages", "event_analyses")) {
      db.update("DELETE FROM " + t + " WHERE event_id IN (SELECT e.id FROM events e JOIN devices d ON d.id = e.device_id WHERE d.asset_no LIKE 'SEC-%')");
    }
    db.update("DELETE FROM events WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'SEC-%')");
    db.update("DELETE FROM device_states WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'SEC-%')");
    db.update("DELETE FROM devices WHERE asset_no LIKE 'SEC-%'");
    cam1 = device("SEC-CAM-1", "CH-1", "北门摄像机", "CAMERA");
    cam2 = device("SEC-CAM-2", "CH-2", "大厅摄像机", "CAMERA");
    fence = device("SEC-FENCE", "FENCE-1", "北侧振动光纤", "OTHER");
    db.update("INSERT INTO ai_algorithms (code, name, threshold, enabled) VALUES ('PERIMETER','周界入侵、攀爬',0.85,true), ('CROWD','人员聚集',0.8,false)");
    registry.sync();
    db.update("INSERT INTO camera_algorithms (camera_id, algorithm_id) SELECT ?, id FROM ai_algorithms", camera("CH-1"));
    db.update("INSERT INTO perimeter_zones (code, name, device_id, camera_id) VALUES ('Z01','北侧周界 01',?,?), ('Z02','北侧周界 02',NULL,NULL)",
        fence, camera("CH-1"));
    boss = boss();
    guard = new Client().login("guard", PASSWORD);
    snapOk = true;
  }

  long device(String no, String point, String name, String category) {
    return db.queryForObject("INSERT INTO devices (asset_no, point_code, name, category, subsystem_id) SELECT ?, ?, ?, ?, id FROM subsystems "
        + "WHERE code = 'SECURITY' RETURNING id", Long.class, no, point, name, category);
  }

  Long camera(String channel) {
    return db.queryForObject("SELECT id FROM cameras WHERE channel_no = ? AND deleted_at IS NULL", Long.class, channel);
  }

  Long algorithm(String code) {
    return db.queryForObject("SELECT id FROM ai_algorithms WHERE code = ?", Long.class, code);
  }

  int count(String sql, Object... args) {
    return db.queryForObject("SELECT count(*) FROM " + sql, Integer.class, args);
  }

  static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.ofHours(8));
  }

  void seen(String no, String channel, String algorithm, String result, String pct, OffsetDateTime at) {
    events.publishEvent(new RecognitionReceived("AI", no, channel, algorithm, result, pct == null ? null : new BigDecimal(pct),
        List.of(new BigDecimal("0.1"), new BigDecimal("0.2"), new BigDecimal("0.3"), new BigDecimal("0.4")), null, at));
  }

  void reading(String point, int value, OffsetDateTime at, boolean old) {
    events.publishEvent(new ReadingsReceived(List.of(new Reading(1, fence, point, BigDecimal.valueOf(value), null, "GOOD", at, old))));
  }

  JsonNode get(String path) throws Exception {
    Reply r = guard.call("GET", path, null);
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data();
  }

  JsonNode find(String path, String name) throws Exception {
    JsonNode d = get(path);
    for (JsonNode x : d.has("items") ? d.get("items") : d) if (name.equals(x.get("name").asString())) return x;
    throw new AssertionError("没有 " + name + "：" + d);
  }

  @Test
  void 台账里的摄像机自动登记_删了就不再出现() throws Exception {
    JsonNode c = find("/cameras?keyword=sec-cam", "北门摄像机");
    assertThat(c.get("displayStatusText").asString()).isEqualTo("未知");
    assertThat(c.get("algorithmNames").toString()).isEqualTo("[\"周界入侵、攀爬\"]"); // 停用的不列
    Long id = camera("CH-1");
    registry.sync();
    assertThat(camera("CH-1")).isEqualTo(id);
    db.update("UPDATE devices SET deleted_at = now() WHERE id = ?", cam1);
    registry.sync();
    assertThat(get("/cameras?keyword=SEC-CAM").get("total").asInt()).isEqualTo(1);
    assertThat(guard.call("POST", "/cameras/" + id + "/play", Map.of("viewType", "LIVE")).http()).isEqualTo(404);
  }

  @Test
  void 看视频留记录_地址要有签名才放行() throws Exception {
    String id = camera("CH-1").toString();
    Reply r = guard.call("POST", "/cameras/" + id + "/play", Map.of("viewType", "LIVE"));
    String url = r.data().get("playUrl").asString();
    assertThat(url).startsWith("ws://video.test/live/CH-1.live.mp4?token=").doesNotContain("test-secret");
    String token = url.split("token=")[1];
    assertThat(OffsetDateTime.parse(r.data().get("expiresAt").asString())).isBetween(now().plusMinutes(4), now().plusMinutes(6));

    assertThat(hook("live", "CH-1", "token=" + token)).isZero();
    assertThat(hook("live", "CH-2", "token=" + token)).isEqualTo(-1); // 换一台不行
    assertThat(hook("other", "CH-1", "token=" + token)).isEqualTo(-1);
    assertThat(hook("live", "CH-1", "")).isEqualTo(-1);
    long past = now().minusMinutes(1).toEpochSecond();
    assertThat(hook("live", "CH-1", "token=" + past + token.substring(token.indexOf('.')))).isEqualTo(-1); // 改时间不行

    String log = r.data().get("viewLogId").asString();
    assertThat(token.split("\\.")[1]).isEqualTo(log);
    stop("CH-1", token.replace("." + log + ".", "." + (Long.parseLong(log) + 1) + ".")); // 改编号不认
    assertThat(count("video_view_logs WHERE ended_at IS NULL")).isEqualTo(1);
    stop("CH-1", token);
    assertThat(db.queryForMap("SELECT real_name_snapshot, camera_name_snapshot, ended_at IS NOT NULL AS ended FROM video_view_logs"))
        .containsEntry("real_name_snapshot", "测试guard").containsEntry("camera_name_snapshot", "北门摄像机").containsEntry("ended", true);
    assertThat(guard.call("POST", "/cameras/" + id + "/play", Map.of("viewType", "PLAYBACK")).message()).isEqualTo("录像还没接入");
    assertThat(count("video_view_logs")).isEqualTo(1);
  }

  void stop(String stream, String token) throws Exception {
    new Client().call("POST", "/video/hooks/stop", Map.of("app", "live", "stream", stream, "params", "token=" + token, "duration", 3));
  }

  int hook(String app, String stream, String params) throws Exception {
    Reply r = new Client().call("POST", "/video/hooks/play", Map.of("app", app, "stream", stream, "params", params, "ip", "1.1.1.1"));
    return r.json().get("code").asInt();
  }

  @Test
  void 有画面的排前面_抓拍能看() throws Exception {
    streams = "{\"stream\":\"CH-2\"}";
    Thread.sleep(5100); // 流清单缓存 5 秒
    JsonNode items = get("/cameras?keyword=SEC-CAM").get("items");
    assertThat(items.get(0).get("name").asString()).isEqualTo("大厅摄像机");
    assertThat(items.get(0).get("videoStatusText").asString()).isEqualTo("有画面");
    assertThat(items.get(1).get("videoStatusText").asString()).isEqualTo("没有画面");

    Reply r = guard.call("POST", "/cameras/" + camera("CH-2") + "/snapshot", null);
    assertThat(r.code()).as(r.toString()).isZero();
    assertThat(snapUrl).startsWith("rtsp://127.0.0.1:554/live/CH-2?token=");
    HttpResponse<byte[]> image = boss.raw("GET", r.data().get("url").asString().replace("/api/v1", ""), null);
    assertThat(image.body()).isEqualTo(JPEG);
    addUser("ops", "MAINTAINER");
    assertThat(new Client().login("ops", PASSWORD).raw("GET", r.data().get("url").asString().replace("/api/v1", ""), null).statusCode())
        .isEqualTo(404);

    snapOk = false;
    Reply bad = guard.call("POST", "/cameras/" + camera("CH-2") + "/snapshot", null);
    assertThat(bad.http()).isEqualTo(503);
    assertThat(bad.message()).isEqualTo("没有抓到画面，请重试");
  }

  @Test
  void 识别结果_重复只存一条_够阈值才报警() throws Exception {
    seen("1", "CH-1", "PERIMETER", "CLIMBING", "93.26", now());
    seen("1", "CH-1", "PERIMETER", "CLIMBING", "93.26", now());
    seen("2", "CH-1", "PERIMETER", "CLIMBING", "84.99", now()); // 没到阈值，只存
    seen("3", "CH-1", "PERIMETER", "PERSON", "99", now()); // 正常结果，只存
    seen("4", "CH-1", "PERIMETER", "INTRUSION", "99", now().minusMinutes(11)); // 晚到，只存
    assertThat(count("recognition_records")).isEqualTo(4);
    assertThat(count("alarm_signals WHERE source = 'M08'")).isEqualTo(1);

    JsonNode x = get("/recognitions?resultCode=CLIMBING&sort=capturedAt").get("items").get(0);
    assertThat(x.get("cameraName").asString()).isEqualTo("北门摄像机");
    assertThat(x.get("resultCodeText").asString()).isEqualTo("攀爬翻越");
    assertThat(x.get("abnormal").asBoolean()).isTrue();
    assertThat(x.get("confidencePct").decimalValue()).isEqualByComparingTo("93.26");
    assertThat(x.get("box").toString()).isEqualTo("[0.1,0.2,0.3,0.4]");
    assertThat(x.get("eventNo").asString()).isNotBlank();
    assertThat(find("/cameras?keyword=SEC-CAM", "北门摄像机").get("openEventId")).isEqualTo(x.get("eventId"));
    assertThat(get("/recognitions?keyword=" + x.get("eventNo").asString()).get("total").asInt()).isEqualTo(1);

    db.update("UPDATE devices SET name = '新名字' WHERE id = ?", cam1); // 旧记录保留当时的名字
    assertThat(get("/recognitions?keyword=北门").get("total").asInt()).isEqualTo(4);
  }

  @Test
  void 停用的_没分配的_看不懂的_都不存() throws Exception {
    seen("1", "CH-1", "CROWD", "CROWD", "99", now());
    seen("2", "CH-2", "PERIMETER", "CLIMBING", "99", now());
    seen("3", "NO-SUCH", "PERIMETER", "CLIMBING", "99", now());
    seen("4", "CH-1", "PERIMETER", "whatever", "99", now());
    seen("5", "CH-1", "PERIMETER", "CLIMBING", "101", now());
    assertThat(count("recognition_records")).isZero();
    assertThat(get("/security/summary").get("todayRecognitionCount").isNull()).isTrue();
  }

  @Test
  void 识别抓拍图能看_一个月后也在() throws Exception {
    Long file = files.save("camera_snapshot", null, "x.jpg", JPEG, now(), null);
    events.publishEvent(new RecognitionReceived("AI", "p1", "CH-1", "PERIMETER", "CLIMBING", new BigDecimal("90"), null, file, now()));
    String url = get("/recognitions").get("items").get(0).get("snapshotUrl").asString();
    assertThat(guard.raw("GET", url.replace("/api/v1", ""), null).body()).isEqualTo(JPEG);
    assertThat(count("files WHERE id = ? AND biz_id = ?", file, camera("CH-1"))).isEqualTo(1);
  }

  @Test
  void 事件带上抓拍图_能看事件的人能打开_别的事件的打不开() throws Exception {
    Long file = files.save("camera_snapshot", null, "x.jpg", JPEG, now(), null);
    Long other = files.save("camera_snapshot", null, "y.jpg", JPEG, now(), null);
    events.publishEvent(new RecognitionReceived("AI", "e1", "CH-1", "PERIMETER", "CLIMBING", new BigDecimal("93"),
        List.of(new BigDecimal("0.1"), new BigDecimal("0.2"), new BigDecimal("0.3"), new BigDecimal("0.4")), file, now()));
    events.publishEvent(new RecognitionReceived("AI", "e2", "CH-1", "PERIMETER", "CLIMBING", new BigDecimal("10"), null, other, now())); // 没报警
    seen("e3", "CH-1", "PERIMETER", "INTRUSION", "99", now()); // 没有图
    long event = db.queryForObject("SELECT event_id FROM alarm_signals WHERE source = 'M08' AND source_signal_no = 'AI:e1'", Long.class);

    JsonNode shots = boss.call("GET", "/events/" + event, null).data().get("snapshots");
    assertThat(shots.size()).isEqualTo(1);
    assertThat(shots.get(0).get("id").asString()).isEqualTo(file.toString());
    assertThat(shots.get(0).get("cameraName").asString()).isEqualTo("北门摄像机");
    assertThat(shots.get(0).get("box").toString()).isEqualTo("[0.1,0.2,0.3,0.4]");

    // 运维只能看派给自己的事件，也不能看智慧安防
    addUser("fixer", "MAINTAINER");
    Client fixer = new Client().login("fixer", PASSWORD);
    assertThat(fixer.raw("GET", "/files/" + file, null).statusCode()).isEqualTo(404);
    db.update("UPDATE events SET assignee_id = (SELECT id FROM users WHERE username = 'fixer') WHERE id = ?", event);
    assertThat(fixer.raw("GET", "/files/" + file, null).body()).isEqualTo(JPEG);
    assertThat(fixer.raw("GET", "/files/" + other, null).statusCode()).isEqualTo(404);
    assertThat(fixer.call("GET", "/recognitions", null).http()).isEqualTo(403);

    db.update("UPDATE events SET status = 'ARCHIVED', close_type = 'FALSE_ALARM', false_alarm_reason = '误报', archived_at = now() WHERE id = ?", event);
    Map<String, byte[]> inside = new java.util.HashMap<>();
    try (var in = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(boss.raw("GET", "/events/" + event + "/package", null).body()),
        java.nio.charset.StandardCharsets.UTF_8)) {
      for (var x = in.getNextEntry(); x != null; x = in.getNextEntry()) inside.put(x.getName(), in.readAllBytes());
    }
    assertThat(inside.get("识别抓拍/1.jpg")).isEqualTo(JPEG);
    assertThat(new String(inside.get("处置记录.html"), java.nio.charset.StandardCharsets.UTF_8)).contains("识别抓拍/1.jpg", "left:10%;top:20%");
  }

  @Test
  void 复核后算准确率() throws Exception {
    for (int i = 1; i <= 21; i++) seen("" + i, "CH-1", "PERIMETER", "PERSON", "90", now());
    assertThat(find("/algorithms", "周界入侵、攀爬").get("accuracyPct").isNull()).isTrue();
    JsonNode items = get("/recognitions?pageSize=100").get("items");
    for (int i = 0; i < 20; i++) {
      if (i == 19) {
        assertThat(find("/algorithms", "周界入侵、攀爬").get("accuracyPct").isNull()).isTrue(); // 只复核了 19 条，先不算
        assertThat(find("/algorithms", "周界入侵、攀爬").get("sampleCount").asInt()).isEqualTo(19);
      }
      Reply r = guard.call("PUT", "/recognitions/" + items.get(i).get("id").asString() + "/review",
          Map.of("reviewResult", i == 0 ? "WRONG" : "CORRECT"));
      assertThat(r.data().get("reviewResultText").asString()).isEqualTo(i == 0 ? "识别错误" : "识别正确");
    }
    JsonNode a = find("/algorithms", "周界入侵、攀爬");
    assertThat(a.get("accuracyPct").decimalValue()).isEqualByComparingTo("95");
    assertThat(a.get("sampleCount").asInt()).isEqualTo(20);
    assertThat(a.get("lastCapturedAt").isNull()).isFalse();
  }

  @Test
  void 只有管理员能改算法_改完马上生效() throws Exception {
    String path = "/algorithms/" + algorithm("CROWD");
    Map<String, Object> q = Map.of("enabled", true, "thresholdPct", 70.5, "cameraIds", List.of(camera("CH-2").toString()));
    assertThat(guard.call("PUT", path, q).http()).isEqualTo(403);
    JsonNode a = boss.call("PUT", path, q).data();
    assertThat(a.get("thresholdPct").decimalValue()).isEqualByComparingTo("70.5");
    assertThat(a.get("cameraIds").toString()).isEqualTo("[\"" + camera("CH-2") + "\"]");
    seen("1", "CH-2", "CROWD", "CROWD", "70.5", now());
    assertThat(count("alarm_signals WHERE source = 'M08'")).isEqualTo(1);

    boss.call("PUT", path, Map.of("enabled", false, "thresholdPct", 70.5)); // 不传摄像机就不动
    assertThat(find("/algorithms", "人员聚集").get("cameraIds").size()).isEqualTo(1);
    assertThat(boss.call("PUT", path, Map.of("enabled", true, "thresholdPct", 0)).data().get("fieldErrors").get("thresholdPct").asString())
        .isEqualTo("填 1 到 100");
    assertThat(boss.call("PUT", path, Map.of("enabled", true, "thresholdPct", 80, "cameraIds", List.of("999999"))).http()).isEqualTo(400);
    assertThat(find("/algorithms", "人员聚集").get("cameraIds").size()).isEqualTo(1); // 失败的一次整个退回
    assertThat(count("operation_logs WHERE module = 'M08' AND succeeded")).isEqualTo(2);
  }

  @Test
  void 周界报警和恢复_连着报只算一次() throws Exception {
    assertThat(find("/perimeter-zones", "北侧周界 01").get("statusText").asString()).isEqualTo("未接入");
    db.update("INSERT INTO device_states (device_id, connection, display_status) VALUES (?, 'ONLINE', 'ONLINE')", fence);
    assertThat(find("/perimeter-zones", "北侧周界 01").get("statusText").asString()).isEqualTo("正常");
    reading("ALARM", 1, now().minusSeconds(3), true); // 补传的旧数据不报
    assertThat(count("alarm_signals WHERE source = 'PERIMETER'")).isZero();
    reading("ALARM", 1, now().minusSeconds(2), false);
    reading("ALARM", 1, now().minusSeconds(1), false);
    JsonNode z = find("/perimeter-zones", "北侧周界 01");
    assertThat(z.get("statusText").asString()).isEqualTo("告警");
    assertThat(z.get("cameraName").asString()).isEqualTo("北门摄像机");
    assertThat(z.get("openEventId").asString()).isNotBlank();
    assertThat(count("alarm_signals WHERE source = 'PERIMETER'")).isEqualTo(1);
    JsonNode s = get("/security/summary");
    assertThat(s.get("todayOpenEventCount").asInt()).isGreaterThanOrEqualTo(1);
    db.update("INSERT INTO perimeter_zones (code, name, armed) VALUES ('Z03','x',false), ('Z04','x',false)");
    s = get("/security/summary");
    assertThat(s.get("zoneCount").asInt()).isEqualTo(4);
    assertThat(s.get("zoneArmedCount").asInt()).isEqualTo(2);
    assertThat(s.get("algorithmCount").asInt()).isEqualTo(2);
    assertThat(s.get("algorithmEnabledCount").asInt()).isEqualTo(1);
    assertThat(s.get("cameraCount").asInt()).isEqualTo(count("devices WHERE category = 'CAMERA' AND deleted_at IS NULL"));
    assertThat(s.get("cameraOnlineCount").isNull()).isTrue(); // 摄像机一台都没上报过，不写 0

    reading("ALARM", 0, now(), false);
    assertThat(find("/perimeter-zones", "北侧周界 01").get("statusText").asString()).isNotEqualTo("未接入");
    assertThat(count("alarm_signals WHERE source = 'PERIMETER' AND recovered_at IS NOT NULL")).isEqualTo(1);

    reading("ARMED", 0, now(), false);
    reading("ALARM", 1, now(), false); // 撤防时不报
    assertThat(find("/perimeter-zones", "北侧周界 01").get("armed").asBoolean()).isFalse();
    assertThat(count("alarm_signals WHERE source = 'PERIMETER'")).isEqualTo(1);
  }

  @Test
  void 周界事件归档了还在报警_重新报一条() {
    reading("ALARM", 1, now().minusSeconds(2), false);
    db.update("UPDATE events SET status = 'ARCHIVED', close_type = 'FALSE_ALARM', false_alarm_reason = '误报', archived_at = now() "
        + "WHERE id = (SELECT event_id FROM alarm_signals WHERE source = 'PERIMETER')");
    reading("ALARM", 1, now().minusMinutes(1), false); // 归档前的读数不算
    assertThat(count("alarm_signals WHERE source = 'PERIMETER'")).isEqualTo(1);
    reading("ALARM", 1, now().plusSeconds(1), false);
    reading("ALARM", 1, now().plusSeconds(2), false);
    assertThat(count("alarm_signals WHERE source = 'PERIMETER'")).isEqualTo(2);
    assertThat(count("events e JOIN alarm_signals s ON s.event_id = e.id WHERE s.source = 'PERIMETER' AND e.status <> 'ARCHIVED'")).isEqualTo(1);
    reading("ALARM", 0, now().plusSeconds(3), false);
    assertThat(count("perimeter_zones WHERE alarm_signal_no IS NOT NULL")).isZero();
  }

  @Test
  void 给助手的数和页面一样_以前的日期不给现在的数() throws Exception {
    assertThat(facts.facts(LocalDate.of(2020, 1, 1), null)).isEmpty(); // 从没识别过
    seen("1", "CH-1", "PERIMETER", "CLIMBING", "99", now());
    LocalDate today = now().toLocalDate();
    Map<String, Object> d = facts.facts(today, null).get(0).data();
    JsonNode s = get("/security/summary");
    assertThat(d.get("识别记录条数")).isEqualTo(1);
    assertThat(d.get("安防告警件数")).isEqualTo(s.get("todayEventCount").asInt());
    assertThat(d.get("摄像机台数")).isEqualTo(s.get("cameraCount").asInt());
    assertThat(d).containsEntry("摄像机在线台数", null);
    assertThat(facts.facts(LocalDate.of(2020, 1, 1), null)).isEmpty(); // 那天什么都没有，不给一组 0
    db.update("UPDATE recognition_records SET captured_at = '2020-01-01 09:00+08'");
    assertThat(facts.facts(LocalDate.of(2020, 1, 1), null).get(0).data()).containsEntry("识别记录条数", 1).doesNotContainKey("摄像机台数");
  }

  @Test
  void 导出和列表条数一致_没权限的拦住() throws Exception {
    for (int i = 0; i < 3; i++) seen("" + i, "CH-1", "PERIMETER", "PERSON", null, now());
    HttpResponse<byte[]> x = boss.raw("GET", "/recognitions/export?keyword=北门", null);
    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(x.body()))) {
      assertThat(book.getFirstSheet().read()).hasSize(4);
    }
    assertThat(guard.call("GET", "/recognitions/export", null).http()).isEqualTo(403);
    addUser("ops", "MAINTAINER");
    Client ops = new Client().login("ops", PASSWORD);
    for (String p : List.of("/security/summary", "/cameras", "/algorithms", "/recognitions", "/perimeter-zones")) {
      assertThat(ops.call("GET", p, null).http()).as(p).isEqualTo(403);
    }
  }
}
