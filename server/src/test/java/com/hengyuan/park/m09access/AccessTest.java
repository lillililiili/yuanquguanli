package com.hengyuan.park.m09access;

import static org.assertj.core.api.Assertions.assertThat;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.DataScope;
import com.hengyuan.park.common.contract.AssistantSource.Fact;
import com.hengyuan.park.common.contract.PassageReceived;
import java.io.ByteArrayInputStream;
import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.JsonNode;

/** M09 通行：预约、审批、过闸、停车、补登记、统计、数据范围。 */
class AccessTest extends ApiTestBase {
  static final ZoneOffset CN = ZoneOffset.ofHours(8);
  static final LocalDate TODAY = LocalDate.now(CN);
  /** 今天零点后过了多久。半夜跑测试时也要能过，所以时间都从这里往前推。 */
  static final OffsetDateTime NOW = OffsetDateTime.now(CN).truncatedTo(ChronoUnit.SECONDS);

  @Autowired ApplicationEventPublisher events;
  @Autowired BookingService bookings;
  @Autowired AccessFacts facts;
  Client boss;
  Client guard;
  Client host;
  int no;

  @BeforeEach
  void data() throws Exception {
    for (String t : List.of("access_hourly", "access_records", "parking_sessions", "visitor_permits", "visitor_bookings",
        "parking_spaces", "vehicles", "people", "gates", "leave_forecasts")) db.update("DELETE FROM " + t);
    db.update("INSERT INTO gates (code, name, type) VALUES ('P1','主入口','PERSON'), ('V1','车辆入口','VEHICLE'), ('V2','车辆出口','VEHICLE')");
    db.update("INSERT INTO people (person_no, name, department, type) VALUES ('E1','万军','运维一班','EMPLOYEE'), ('E2','谢琳','综合办公室','EMPLOYEE')");
    db.update("INSERT INTO vehicles (plate_no, person_id, type) SELECT '鲁A8V857', id, 'EMPLOYEE' FROM people WHERE person_no = 'E1'");
    db.update("INSERT INTO parking_spaces (space_no, zone, has_charger, usage_type) VALUES ('A-001','A',true,'GENERAL'), "
        + "('A-033','A',false,'GENERAL'), ('B-001','B',false,'VISITOR'), ('C-001','C',false,'LONG_TERM')");
    addUser("host", "VISITOR_APPROVER");
    addUser("host2", "VISITOR_APPROVER");
    addUser("leader", "PARK_LEADER");
    boss = boss();
    guard = as("guard");
    host = as("host");
  }

  Client as(String name) throws Exception {
    return new Client().login(name, PASSWORD);
  }

  CurrentUser user(String name, String role, DataScope scope) {
    return new CurrentUser(userId(name), name, name, null, role, role, scope, Set.of(), false, 0);
  }

  Long userId(String name) {
    return db.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, name);
  }

  Long gate(String code) {
    return db.queryForObject("SELECT id FROM gates WHERE code = ?", Long.class, code);
  }

  static OffsetDateTime at(LocalDate d, int h, int m) {
    return d.atTime(LocalTime.of(h, m)).atOffset(CN);
  }

  Map<String, Object> form(String name, String phone, String host, String plate) {
    Map<String, Object> f = new HashMap<>();
    f.put("visitorName", name);
    f.put("visitorPhone", phone);
    f.put("company", "电力试验中心");
    f.put("hostUserId", userId(host).toString());
    f.put("reason", "设备技术交流");
    f.put("plateNo", plate);
    f.put("visitStart", at(TODAY, 0, 0).toString());
    f.put("visitEnd", at(TODAY, 23, 59).toString());
    return f;
  }

  Reply book(Client c, Map<String, Object> f) throws Exception {
    return c.call("POST", "/visitor-bookings", f, "Idempotency-Key", key());
  }

  String booked(String name, String phone, String host, String plate) throws Exception {
    Reply r = book(boss, form(name, phone, host, plate));
    assertThat(r.code()).as(r.toString()).isZero();
    return r.data().get("id").asString();
  }

  /** 从返回的二维码图片里真的扫出内容。 */
  static String scan(String dataUrl) throws Exception {
    String svg = new String(Base64.getDecoder().decode(dataUrl.split(",")[1]), StandardCharsets.UTF_8);
    Matcher box = Pattern.compile("viewBox=\"0 0 (\\d+) ").matcher(svg);
    assertThat(box.find()).isTrue();
    int n = Integer.parseInt(box.group(1));
    int[] px = new int[n * n * 16];
    Arrays.fill(px, 0xFFFFFF);
    Matcher m = Pattern.compile("M(\\d+) (\\d+)h1v1").matcher(svg);
    while (m.find()) {
      int x = Integer.parseInt(m.group(1)) * 4;
      int y = Integer.parseInt(m.group(2)) * 4;
      for (int i = 0; i < 16; i++) px[(y + i / 4) * n * 4 + x + i % 4] = 0;
    }
    // 图是自己画的，端正没噪点。不加这个提示，识别库约千分之三找不到定位角，测试会偶尔失败
    return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(n * 4, n * 4, px))),
        Map.of(DecodeHintType.PURE_BARCODE, true)).getText();
  }

  void pass(String recordNo, String gate, String dir, String type, String result, String personNo, String token, String plate,
      String space, OffsetDateTime at) {
    events.publishEvent(new PassageReceived("T", recordNo, gate, dir, type, type.equals("VEHICLE") ? "PLATE" : "FACE", result,
        result.equals("PASSED") ? null : "人脸不匹配", personNo, token, plate, space, at));
  }

  void person(String dir, String personNo, String token, OffsetDateTime at) {
    pass("r" + ++no, "P1", dir, "PERSON", "PASSED", personNo, token, null, null, at);
  }

  void car(String dir, String plate, String space, OffsetDateTime at) {
    pass("r" + ++no, dir.equals("IN") ? "V1" : "V2", dir, "VEHICLE", "PASSED", null, null, plate, space, at);
  }

  JsonNode summary(Client c) throws Exception {
    return c.call("GET", "/access/summary", null).data();
  }

  JsonNode booking(String id) throws Exception {
    return boss.call("GET", "/visitor-bookings/" + id, null).data();
  }

  String space(String spaceNo) {
    return db.queryForObject("SELECT status FROM parking_spaces WHERE space_no = ?", String.class, spaceNo);
  }

  static String enc(Object s) {
    return URLEncoder.encode(s.toString(), StandardCharsets.UTF_8);
  }

  static List<String> texts(JsonNode array) {
    List<String> out = new ArrayList<>();
    array.forEach(x -> out.add(x.asString()));
    return out;
  }

  Map<String, Object> manual(String bookingId, String type, String dir, String gate, String plate, OffsetDateTime at) {
    Map<String, Object> f = new HashMap<>();
    f.put("bookingId", bookingId);
    f.put("subjectType", type);
    f.put("direction", dir);
    f.put("gateId", gate(gate).toString());
    f.put("plateNo", plate);
    f.put("passedAt", at.toString());
    f.put("reason", "闸机没识别到");
    return f;
  }

  Reply register(Client c, Map<String, Object> f) throws Exception {
    return c.call("POST", "/access/records/manual", f, "Idempotency-Key", key());
  }

  // ———— 预约和审批 ————

  @Test
  void 预约填错的逐项提示_手机号打码() throws Exception {
    Map<String, Object> bad = form(" ", "123", "host", "ABC");
    JsonNode f = book(boss, bad).data().get("fieldErrors");
    assertThat(f.get("visitorName").asString()).isEqualTo("请输入访客姓名");
    assertThat(f.get("visitorPhone").asString()).contains("11 位");
    assertThat(book(boss, form("吴昊", "13900000001", "host", "ABC")).data().at("/fieldErrors/plateNo").asString()).contains("车牌号不对");
    assertThat(book(boss, form("吴昊", "13900000001", "guard", null)).data().at("/fieldErrors/hostUserId").asString()).contains("受访人");
    Map<String, Object> past = form("吴昊", "13900000001", "host", null);
    past.put("visitStart", at(TODAY.minusDays(1), 9, 0).toString());
    past.put("visitEnd", at(TODAY.minusDays(1), 10, 0).toString());
    assertThat(book(boss, past).data().at("/fieldErrors/visitEnd").asString()).contains("已经过了");
    past.put("visitEnd", at(TODAY.plusDays(1), 10, 0).toString());
    assertThat(book(boss, past).data().at("/fieldErrors/visitEnd").asString()).contains("同一天");

    Reply ok = book(boss, form("吴昊", "13900000001", "host", "鲁a·12345"));
    assertThat(ok.data().get("bookingNo").asString()).matches("VB-\\d{8}-001");
    assertThat(ok.data().get("visitorPhoneMasked").asString()).isEqualTo("139****0001");
    assertThat(ok.toString()).doesNotContain("13900000001");
    assertThat(ok.data().get("plateNo").asString()).isEqualTo("鲁A12345");
    assertThat(ok.data().get("statusText").asString()).isEqualTo("待审批");
    Reply dup = book(boss, form("吴昊", "13900000001", "host", null));
    assertThat(dup.code()).isEqualTo(40903);
    assertThat(dup.data().at("/fieldErrors/visitorPhone").asString()).contains("已有预约");
  }

  @Test
  void 同一个编号提交十次只有一条预约() throws Exception {
    String key = key();
    Map<String, Object> f = form("吴昊", "13900000001", "host", null);
    List<CompletableFuture<Integer>> all = java.util.stream.IntStream.range(0, 10).mapToObj(i -> CompletableFuture.supplyAsync(() -> {
      try {
        return boss.call("POST", "/visitor-bookings", f, "Idempotency-Key", key).code();
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    })).toList();
    for (CompletableFuture<Integer> c : all) assertThat(c.join()).isIn(0, 40904);
    assertThat(db.queryForObject("SELECT count(*) FROM visitor_bookings", Integer.class)).isEqualTo(1);
  }

  @Test
  void 只有受访人能审批自己的_两个人同时点只成一个() throws Exception {
    String id = booked("吴昊", "13900000001", "host", "鲁A12345");
    assertThat(as("host2").call("GET", "/visitor-bookings/" + id, null).code()).isEqualTo(40401);
    assertThat(as("host2").call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", false)).code()).isEqualTo(40401);
    assertThat(guard.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", false)).code()).isEqualTo(40301);
    assertThat(texts(host.call("GET", "/visitor-bookings/" + id, null).data().get("allowedActions"))).containsExactly("APPROVE", "REJECT");

    List<CompletableFuture<Integer>> two = java.util.stream.Stream.of(host, boss).map(c -> CompletableFuture.supplyAsync(() -> {
      try {
        return c.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", true)).code();
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    })).toList();
    assertThat(two.stream().map(CompletableFuture::join).toList()).containsExactlyInAnyOrder(0, 40902);
    JsonNode b = booking(id);
    assertThat(b.get("statusText").asString()).isEqualTo("已审批");
    assertThat(b.get("permitStatusText").asString()).isEqualTo("已生效");
    assertThat(b.get("spaceNo").asString()).isEqualTo("B-001");
    assertThat(b.get("qrCodeUrl").isNull()).isTrue();
    assertThat(space("B-001")).isEqualTo("RESERVED");
    assertThat(db.queryForObject("SELECT count(*) FROM parking_spaces WHERE status = 'RESERVED'", Integer.class)).isEqualTo(1);
  }

  @Test
  void 拒绝要写原因_拒绝后不能再通过() throws Exception {
    String id = booked("吴昊", "13900000001", "host", null);
    assertThat(host.call("POST", "/visitor-bookings/" + id + "/reject", Map.of("reason", " ")).data().at("/fieldErrors/reason").asString())
        .isEqualTo("请填写拒绝原因");
    assertThat(host.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", true)).message()).contains("没填车牌");
    assertThat(host.call("POST", "/visitor-bookings/" + id + "/reject", Map.of("reason", "改期")).code()).isZero();
    assertThat(host.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", false)).code()).isEqualTo(40902);
    assertThat(booking(id).get("rejectReason").asString()).isEqualTo("改期");
    assertThat(book(boss, form("吴昊", "13900000001", "host", null)).code()).isZero(); // 拒绝后可以重新约
  }

  @Test
  void 预约当天没来_标未到访并放开车位() throws Exception {
    String id = booked("吴昊", "13900000001", "host", "鲁A12345");
    host.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", true));
    bookings.expire();
    assertThat(booking(id).get("statusText").asString()).isEqualTo("已审批");
    db.update("UPDATE visitor_bookings SET visit_start = visit_start - interval '1 day', visit_end = visit_end - interval '1 day'");
    bookings.expire();
    JsonNode b = booking(id);
    assertThat(b.get("statusText").asString()).isEqualTo("未到访");
    assertThat(b.get("permitStatusText").asString()).isEqualTo("已收回");
    assertThat(b.get("parkingStatusText").asString()).isEqualTo("已释放");
    assertThat(space("B-001")).isEqualTo("FREE");
  }

  // ———— 过闸 ————

  @Test
  void 访客带车走完一趟() throws Exception {
    String id = booked("吴昊", "13900000001", "host", "鲁A12345");
    String old = scan(host.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", true)).data().get("qrCodeUrl").asString());
    String token = scan(host.call("POST", "/visitor-bookings/" + id + "/qr-code", null).data().get("qrCodeUrl").asString());
    assertThat(token).isNotEqualTo(old);
    assertThat(db.queryForObject("SELECT qr_token_hash FROM visitor_permits", String.class)).doesNotContain(token);

    OffsetDateTime t = NOW.minusMinutes(4);
    db.update("UPDATE visitor_bookings SET visit_start = ?", at(t.toLocalDate(), 0, 0));
    car("IN", "鲁A·12345", null, t);
    assertThat(space("B-001")).isEqualTo("OCCUPIED");
    assertThat(booking(id).get("statusText").asString()).isEqualTo("已审批"); // 车进了不算人到了
    person("IN", null, old, t.plusSeconds(20)); // 旧码认不出是谁
    assertThat(booking(id).get("status").asString()).isEqualTo("APPROVED");
    person("IN", null, token, t.plusSeconds(30));
    assertThat(booking(id).get("statusText").asString()).isEqualTo("已到访");
    person("OUT", null, token, t.plusMinutes(1));
    JsonNode b = booking(id);
    assertThat(b.get("statusText").asString()).isEqualTo("已离园");
    assertThat(b.get("permitStatusText").asString()).isEqualTo("已收回");
    assertThat(b.get("vehicleInPark").asBoolean()).isTrue();
    assertThat(b.get("vehicleStatusText").asString()).isEqualTo("在场");
    assertThat(space("B-001")).isEqualTo("OCCUPIED"); // 人走了车还在
    car("OUT", "鲁A12345", null, t.plusMinutes(2));
    assertThat(space("B-001")).isEqualTo("FREE");
    assertThat(booking(id).get("parkingStatusText").asString()).isEqualTo("已释放");
    assertThat(booking(id).get("vehicleStatusText").asString()).isEqualTo("已出场");
    JsonNode r = boss.call("GET", "/access/records?bookingId=" + id, null).data();
    assertThat(r.get("total").asInt()).isEqualTo(4);
    assertThat(r.at("/items/0/spaceNo").asString()).isEqualTo("B-001");
    assertThat(r.at("/items/0/name").asString()).isEqualTo("吴昊");
  }

  @Test
  void 同一条报两次只算一次_看不懂的跳过() throws Exception {
    for (int i = 0; i < 3; i++) pass("same", "P1", "IN", "PERSON", "PASSED", "E1", null, null, null, NOW);
    pass("x1", "没登记", "IN", "PERSON", "PASSED", "E1", null, null, null, NOW);
    pass("x2", "P1", "SIDEWAYS", "PERSON", "PASSED", "E1", null, null, null, NOW);
    pass("x3", "P1", "IN", "PERSON", "PASSED", "E1", null, null, null, null);
    assertThat(db.queryForObject("SELECT count(*) FROM access_records", Integer.class)).isEqualTo(1);
    assertThat(db.queryForObject("SELECT sum(in_count) FROM access_hourly", Integer.class)).isEqualTo(1);
  }

  @Test
  void 补传的旧记录不改停车状态_漏识别出场也能再进() throws Exception {
    OffsetDateTime t = NOW.minusMinutes(5);
    car("IN", "鲁A8V857", "C-001", t);
    car("OUT", "鲁A8V857", null, t.plusMinutes(2));
    car("IN", "鲁A8V857", "A-033", t.plusMinutes(1)); // 晚到的旧记录
    assertThat(summary(boss).get("carsInPark").asInt()).isZero();
    assertThat(space("A-033")).isEqualTo("FREE");
    car("IN", "鲁A8V857", "C-001", t.plusMinutes(3));
    car("IN", "鲁A8V857", "A-033", t.plusMinutes(4)); // 中间没识别到出场
    assertThat(summary(boss).get("carsInPark").asInt()).isEqualTo(1);
    assertThat(space("C-001")).isEqualTo("FREE");
    assertThat(space("A-033")).isEqualTo("OCCUPIED");
  }

  // ———— 统计 ————

  @Test
  void 没接通时返回空_不当成零() throws Exception {
    JsonNode s = summary(boss);
    for (String k : List.of("peopleInPark", "peopleInCount", "carsInPark", "spaceFree", "spaceTotal", "chargerFree", "dataAt")) {
      assertThat(s.get(k).isNull()).as(k).isTrue();
    }
    assertThat(s.get("visitorTodayCount").asInt()).isZero();
    assertThat(boss.call("GET", "/access/hourly", null).data().get("items").size()).isZero();
    assertThat(boss.call("GET", "/access/hourly", null).data().get("leaveForecast").isNull()).isTrue();
    assertThat(boss.call("GET", "/parking/spaces", null).data().size()).isZero();
    // 只接了门禁，停车的数还是空
    person("IN", "E1", null, NOW);
    assertThat(summary(boss).get("peopleInPark").asInt()).isEqualTo(1);
    assertThat(summary(boss).get("carsInPark").isNull()).isTrue();
  }

  @Test
  void 统计_趋势_列表的数对得上() throws Exception {
    OffsetDateTime t = at(TODAY, 0, 0);
    person("IN", "E1", null, t);
    person("OUT", "E1", null, t.plusSeconds(1));
    person("IN", "E1", null, t.plusSeconds(2));
    person("IN", "E2", null, t.plusSeconds(3));
    person("OUT", "E2", null, t.plusSeconds(4));
    pass("d1", "P1", "IN", "PERSON", "DENIED", "E2", null, null, null, t.plusSeconds(5));
    pass("a1", "P1", "IN", "PERSON", "ALARM", null, null, null, null, t.plusSeconds(6));
    car("IN", "鲁A8V857", "A-001", t.plusSeconds(7));
    JsonNode s = summary(boss);
    assertThat(s.get("peopleInPark").asInt()).isEqualTo(1);
    assertThat(s.get("employeeInPark").asInt()).isEqualTo(1);
    assertThat(s.get("peopleInCount").asInt()).isEqualTo(4);
    assertThat(s.get("peopleOutCount").asInt()).isEqualTo(2);
    assertThat(s.get("chargerFree").asInt()).isZero();
    assertThat(s.get("spaceFree").asInt()).isEqualTo(3);
    List<Fact> told = facts.facts(TODAY, user("boss", "SUPER_ADMIN", DataScope.ALL)); // 给助手的数和页面一样
    assertThat(told).extracting(Fact::title).containsExactly("人员通行", "车辆和车位");
    assertThat(told.get(0).data()).containsEntry("入园人次", 4).containsEntry("离园人次", 2).containsEntry("在园人数", 1L);
    assertThat(told.get(1).data()).containsEntry("在场车辆", 1).containsEntry("空车位", 3);
    CurrentUser all = user("boss", "SUPER_ADMIN", DataScope.ALL);
    assertThat(facts.facts(TODAY.minusDays(1), all)).isEmpty();
    String q = "?subjectType=PERSON&direction=IN&startAt=" + enc(t);
    assertThat(boss.call("GET", "/access/records" + q + "&result=PASSED,ALARM", null).data().get("total").asInt()).isEqualTo(4);
    JsonNode h = boss.call("GET", "/access/hourly?subjectType=PERSON&date=" + TODAY, null).data();
    assertThat(h.at("/items/0/inCount").asInt()).isEqualTo(4);
    assertThat(h.at("/items/0/deniedCount").asInt()).isEqualTo(1);
    assertThat(h.get("items").size()).isEqualTo(1); // 后面的小时还没有数，不补 0
    assertThat(boss.call("GET", "/access/hourly?date=" + TODAY.minusDays(1), null).data().get("items").size()).isZero();

    db.update("INSERT INTO leave_forecasts (batch_no, target_time, subject_type, forecast_count, generated_at) VALUES "
        + "('old', ?, 'PERSON', 1, now() - interval '1 hour'), ('new', ?, 'PERSON', 88, now())", at(TODAY, 18, 0), at(TODAY, 18, 0));
    JsonNode f = boss.call("GET", "/access/hourly", null).data().get("leaveForecast");
    assertThat(f.size()).isEqualTo(1);
    assertThat(f.at("/0/forecastCount").asInt()).isEqualTo(88);

    // 挪到 3 天前：那天照给；前天系统已经在用，但没人进出，不给一组 0
    db.update("UPDATE access_records SET passed_at = passed_at - interval '3 days'");
    db.update("UPDATE access_hourly SET hour_start = hour_start - interval '3 days'");
    assertThat(facts.facts(TODAY.minusDays(3), all).get(0).data()).containsEntry("入园人次", 4).doesNotContainKey("在园人数");
    assertThat(facts.facts(TODAY.minusDays(2), all)).isEmpty();
  }

  // ———— 数据范围 ————

  @Test
  void 审批员只看到来访自己的_导出和推送也一样() throws Exception {
    String mine = booked("吴昊", "13900000001", "host", null);
    String other = booked("任涛", "13900000002", "host2", null);
    String t1 = scan(boss.call("POST", "/visitor-bookings/" + mine + "/approve", Map.of("needParking", false)).data().get("qrCodeUrl").asString());
    String t2 = scan(boss.call("POST", "/visitor-bookings/" + other + "/approve", Map.of("needParking", false)).data().get("qrCodeUrl").asString());
    Socket s = new Socket();
    s.open(host, "[\"parking\"]");
    assertThat(s.next()).contains("subscribed");
    person("IN", "E1", null, NOW);
    person("IN", null, t2, NOW);
    person("IN", null, t1, NOW);
    assertThat(s.next()).contains("吴昊");
    assertThat(s.got).isEmpty();

    assertThat(host.call("GET", "/visitor-bookings", null).data().get("total").asInt()).isEqualTo(1);
    assertThat(host.call("GET", "/visitor-bookings/counts", null).data().get("total").asInt()).isEqualTo(1);
    assertThat(host.call("GET", "/access/records", null).data().get("total").asInt()).isEqualTo(1);
    assertThat(host.call("GET", "/access/records?bookingId=" + other, null).data().get("total").asInt()).isZero();
    List<Fact> told = facts.facts(TODAY, user("host", "VISITOR_APPROVER", DataScope.OWN));
    assertThat(told).extracting(Fact::title).containsExactly("访客预约");
    assertThat(told.get(0).data()).containsEntry("预约人数", 1).containsEntry("已到访人数", 1);
    JsonNode sum = summary(host);
    assertThat(sum.get("visitorTodayCount").asInt()).isEqualTo(1);
    assertThat(sum.get("peopleInPark").isNull()).isTrue();
    assertThat(host.call("GET", "/access/hourly", null).code()).isEqualTo(40301);
    assertThat(host.call("GET", "/parking/spaces", null).code()).isEqualTo(40301);
    JsonNode found = host.call("GET", "/access/search?keyword=" + enc("任涛"), null).data();
    assertThat(found.get("people").size()).isZero();
    assertThat(host.call("GET", "/access/search?keyword=" + enc("万军"), null).data().get("people").size()).isZero();
    assertThat(host.call("GET", "/access/search?keyword=" + enc("吴"), null).data().at("/people/0/inPark").asBoolean()).isTrue();
    assertThat(host.call("GET", "/visitor-bookings/hosts", null).data().size()).isEqualTo(1);
    assertThat(book(host, form("代约", "13900000003", "host2", null)).code()).isEqualTo(40001);
    assertThat(register(host, manual(mine, "PERSON", "OUT", "P1", null, NOW)).code()).isEqualTo(40301);
    assertThat(host.call("GET", "/visitor-bookings/export", null).code()).isEqualTo(40301);
    assertThat(guard.call("GET", "/visitor-bookings", null).data().get("total").asInt()).isEqualTo(2);
    Client viewer = as("viewer");
    assertThat(viewer.call("GET", "/visitor-bookings", null).code()).isEqualTo(40301);
    assertThat(viewer.call("GET", "/access/summary", null).code()).isZero();
  }

  @Test
  void 列表翻页和导出行数一致() throws Exception {
    for (int i = 0; i < 125; i++) person(i % 2 == 0 ? "IN" : "OUT", "E1", null, at(TODAY, 0, 0).minusMinutes(i));
    Client leader = as("leader");
    java.util.Set<String> ids = new java.util.HashSet<>();
    for (int p = 1; p <= 7; p++) {
      leader.call("GET", "/access/records?keyword=" + enc("万") + "&page=" + p, null).data().get("items").forEach(x -> ids.add(x.get("id").asString()));
    }
    assertThat(ids).hasSize(125);
    HttpResponse<byte[]> x = leader.raw("GET", "/access/records/export?direction=IN", null);
    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(x.body()))) {
      List<Row> rows = book.getFirstSheet().read();
      assertThat(rows).hasSize(64);
      assertThat(rows.get(1).getCellText(2)).isEqualTo("入园");
      assertThat(rows.get(1).getOptionalCell(6).map(c -> c.getValue()).orElse(null)).isNull();
    }
  }

  // ———— 补登记、检索 ————

  @Test
  void 补登记_状态不对的不让补_连点只一条() throws Exception {
    String id = booked("吴昊", "13900000001", "host", "鲁A12345");
    OffsetDateTime t = NOW.minusSeconds(30);
    db.update("UPDATE visitor_bookings SET visit_start = ?", at(t.toLocalDate(), 0, 0));
    assertThat(register(guard, manual(id, "PERSON", "IN", "P1", null, t)).message()).contains("待审批，不能补入园");
    boss.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", false));
    assertThat(register(guard, manual(id, "PERSON", "OUT", "P1", null, t)).code()).isEqualTo(40902);
    assertThat(register(guard, manual(id, "PERSON", "IN", "V1", null, t)).message()).contains("不走人员");
    assertThat(register(guard, manual(id, "PERSON", "IN", "P1", null, NOW.plusHours(1))).message()).contains("不能晚于现在");
    Map<String, Object> f = manual(id, "PERSON", "IN", "P1", null, t);
    String key = key();
    Reply ok = guard.call("POST", "/access/records/manual", f, "Idempotency-Key", key);
    assertThat(ok.code()).as(ok.toString()).isZero();
    assertThat(ok.data().get("methodText").asString()).isEqualTo("人工补登记");
    assertThat(ok.data().get("manualByName").asString()).isEqualTo("测试guard");
    assertThat(guard.call("POST", "/access/records/manual", f, "Idempotency-Key", key).code()).isZero();
    assertThat(db.queryForObject("SELECT count(*) FROM access_records", Integer.class)).isEqualTo(1);
    assertThat(register(guard, f).code()).isEqualTo(40902);

    assertThat(register(guard, manual(id, "VEHICLE", "OUT", "V2", null, t)).message()).contains("不在场");
    assertThat(register(guard, manual(id, "VEHICLE", "IN", "V1", "鲁B99999", t)).message()).contains("不一样");
    assertThat(register(guard, manual(id, "VEHICLE", "IN", "V1", null, t)).code()).isZero();
    assertThat(register(guard, manual(null, "VEHICLE", "OUT", "V2", "鲁A12345", t.plusSeconds(1))).code()).isZero();
    assertThat(register(guard, manual(id, "PERSON", "OUT", "P1", null, t.plusSeconds(1))).code()).isZero();
    assertThat(booking(id).get("statusText").asString()).isEqualTo("已离园");
    // 只有人工补的，说明系统没接通，在园人数仍然是空
    assertThat(summary(boss).get("peopleInPark").isNull()).isTrue();
  }

  @Test
  void 离园先报_补入园后自动变成已离园() throws Exception {
    String id = booked("吴昊", "13900000001", "host", null);
    OffsetDateTime t = NOW.minusSeconds(30);
    db.update("UPDATE visitor_bookings SET visit_start = ?", at(t.toLocalDate(), 0, 0));
    String token = scan(boss.call("POST", "/visitor-bookings/" + id + "/approve", Map.of("needParking", false)).data().get("qrCodeUrl").asString());
    person("OUT", null, token, NOW);
    assertThat(booking(id).get("statusText").asString()).isEqualTo("已审批");
    assertThat(register(guard, manual(id, "PERSON", "IN", "P1", null, t)).code()).isZero();
    assertThat(booking(id).get("statusText").asString()).isEqualTo("已离园");
  }

  @Test
  void 按姓名和车牌检索() throws Exception {
    car("IN", "鲁A8V857", "C-001", NOW);
    person("IN", "E1", null, NOW);
    JsonNode a = boss.call("GET", "/access/search?keyword=" + enc("a·8v8"), null).data();
    assertThat(a.at("/vehicles/0/ownerName").asString()).isEqualTo("万军");
    assertThat(a.at("/vehicles/0/spaceNo").asString()).isEqualTo("C-001");
    assertThat(a.get("vehicles").size()).isEqualTo(1);
    JsonNode b = boss.call("GET", "/access/search?keyword=" + enc("万军"), null).data();
    assertThat(b.at("/people/0/inPark").asBoolean()).isTrue();
    assertThat(b.at("/people/0/lastGateName").asString()).isEqualTo("主入口");
    assertThat(b.at("/people/0/kindText").asString()).isEqualTo("员工");
    assertThat(b.at("/vehicles/0/plateNo").asString()).isEqualTo("鲁A8V857");
    assertThat(boss.call("GET", "/access/search?keyword=" + enc(" "), null).code()).isEqualTo(40001);
    assertThat(boss.call("GET", "/access/search?keyword=" + enc("%"), null).data().get("people").size()).isZero();
  }
}
