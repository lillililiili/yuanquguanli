package com.hengyuan.park.m03iot;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.contract.CommandFinished;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.ForecastReceived;
import com.hengyuan.park.common.contract.PassageReceived;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.RecognitionReceived;
import com.hengyuan.park.common.contract.StrategySuggested;
import com.hengyuan.park.common.file.FileService;
import com.hivemq.client.mqtt.MqttGlobalPublishFilter;
import com.hivemq.client.mqtt.datatypes.MqttQos;
import com.hivemq.client.mqtt.mqtt5.Mqtt5AsyncClient;
import com.hivemq.client.mqtt.mqtt5.Mqtt5Client;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import javax.imageio.ImageIO;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import tools.jackson.databind.JsonNode;

/** 设备接入：真的消息服务，测试自己扮演网关。 */
@Import(IotTest.Heard.class)
class IotTest extends ApiTestBase {
  static final GenericContainer<?> EMQX = new GenericContainer<>("emqx/emqx:5.8.6").withExposedPorts(1883)
      .waitingFor(Wait.forLogMessage(".*EMQX .* is running now.*", 1));

  static {
    EMQX.start();
  }

  @DynamicPropertySource
  static void mqtt(DynamicPropertyRegistry r) {
    r.add("park.mqtt.url", () -> "mqtt://" + EMQX.getHost() + ":" + EMQX.getMappedPort(1883));
    r.add("park.mqtt.username", () -> "park-server");
    r.add("park.mqtt.password", () -> "server-pass");
  }

  /** 别的模块会收到什么。 */
  @TestConfiguration
  static class Heard {
    final BlockingQueue<ReadingsReceived> readings = new LinkedBlockingQueue<>();
    final BlockingQueue<CommandFinished> finished = new LinkedBlockingQueue<>();
    final BlockingQueue<Object> records = new LinkedBlockingQueue<>();

    @EventListener
    void on(ReadingsReceived e) {
      readings.add(e);
    }

    @EventListener
    void on(CommandFinished e) {
      finished.add(e);
    }

    @EventListener
    void on(PassageReceived e) {
      records.add(e);
    }

    @EventListener
    void on(RecognitionReceived e) {
      records.add(e);
    }

    @EventListener
    void on(ForecastReceived e) {
      records.add(e);
    }

    @EventListener
    void on(StrategySuggested e) {
      records.add(e);
    }
  }

  @Autowired Heard heard;
  @Autowired MqttLink link;
  @Autowired DeviceStates states;
  @Autowired GatewayAlarms gatewayAlarms;
  @Autowired CommandService commands;
  @Autowired DeviceControl control;
  @Autowired IotMapper mapper;
  @Autowired ReadingIngest ingest;

  Mqtt5AsyncClient gateway;
  final BlockingQueue<JsonNode> toDevice = new LinkedBlockingQueue<>();
  long gatewayId;
  long ac;
  long breaker;
  long pcs;
  long temp;
  long mode;

  @BeforeEach
  void setUp() throws Exception {
    clean();
    heard.readings.clear();
    heard.finished.clear();
    heard.records.clear();
    gatewayId = db.queryForObject("INSERT INTO gateways (code, name, subsystem_id, secret_hash) "
        + "SELECT 'GW-T1', '测试网关', id, ? FROM subsystems WHERE code = 'BA' RETURNING id", Long.class, Tokens.sha256("s3cret"));
    ac = device("IT-AC-1", "AC", "BA", true);
    breaker = device("IT-CAB-1", "CABINET", "POWER", true);
    pcs = device("IT-PCS-1", "PCS", "POWER", true);
    temp = point(ac, "temp", "AC1.temp", "0.1");
    mode = point(ac, "mode", "AC1.mode", "1");
    point(breaker, "switch", "CAB1.sw", "1");
    point(pcs, "power_kw", "PCS1.p", "1");

    gateway = Mqtt5Client.builder().identifier("gw-test").serverHost(EMQX.getHost()).serverPort(EMQX.getMappedPort(1883)).buildAsync();
    gateway.publishes(MqttGlobalPublishFilter.ALL, m -> toDevice.add(JSON.readTree(m.getPayloadAsBytes())));
    gateway.connect().get(5, TimeUnit.SECONDS);
    gateway.subscribeWith().topicFilter("park/GW-T1/commands").qos(MqttQos.AT_LEAST_ONCE).send().get(5, TimeUnit.SECONDS);
    await(() -> link.connected());
  }

  @AfterEach
  void clean() throws Exception {
    if (gateway != null) gateway.disconnect().get(5, TimeUnit.SECONDS);
    gateway = null;
    db.update("DELETE FROM device_commands");
    for (String t : List.of("recognition_records", "camera_algorithms", "cameras")) db.update("DELETE FROM " + t);
    db.update("DELETE FROM ai_algorithms WHERE code = 'IT-ALGO'");
    db.update("DELETE FROM files WHERE file_name = 'IT-CAM-1.jpg'");
    for (String t : List.of("load_forecasts", "leave_forecasts", "peak_strategies")) db.update("DELETE FROM " + t);
    for (String t : List.of("point_latest", "point_readings", "point_hourly", "point_hours_dirty")) {
      db.update("DELETE FROM " + t + " WHERE point_id IN (SELECT p.id FROM device_points p JOIN devices d ON d.id = p.device_id WHERE d.asset_no LIKE 'IT-%')");
    }
    db.update("DELETE FROM device_states WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'IT-%')");
    db.update("DELETE FROM device_points WHERE device_id IN (SELECT id FROM devices WHERE asset_no LIKE 'IT-%')");
    db.update("DELETE FROM devices WHERE asset_no LIKE 'IT-%'");
    db.update("DELETE FROM gateways");
    String mine = " WHERE event_id IN (SELECT id FROM events WHERE dedup_key LIKE 'GATEWAY:%')";
    for (String t : List.of("event_linkages", "event_timelines", "alarm_signals")) db.update("DELETE FROM " + t + mine);
    db.update("DELETE FROM notifications WHERE biz_type = 'event' AND biz_id IN (SELECT id FROM events WHERE dedup_key LIKE 'GATEWAY:%')");
    db.update("DELETE FROM events WHERE dedup_key LIKE 'GATEWAY:%'");
  }

  long device(String no, String category, String subsystem, boolean controllable) {
    return db.queryForObject("INSERT INTO devices (asset_no, point_code, name, category, subsystem_id, controllable) "
        + "SELECT ?, ?, ?, ?, id, ? FROM subsystems WHERE code = ? RETURNING id", Long.class, no, no, "测试" + category, category,
        controllable, subsystem);
  }

  long point(long device, String code, String address, String scale) {
    return db.queryForObject("INSERT INTO device_points (device_id, code, name, unit, source_address, scale, gateway_id) "
        + "VALUES (?, ?, ?, '℃', ?, ?::numeric, ?) RETURNING id", Long.class, device, code, code, address, scale, gatewayId);
  }

  static Map<String, Object> item(String address, Object value, OffsetDateTime at) {
    Map<String, Object> m = new java.util.HashMap<>();
    m.put("address", address);
    m.put("value", value);
    m.put("collectedAt", at.toString());
    return m;
  }

  void publish(String code, String topic, Object body) throws Exception {
    byte[] b = body instanceof String s ? s.getBytes() : JSON.writeValueAsBytes(body);
    gateway.publishWith().topic("park/" + code + "/" + topic).qos(MqttQos.AT_LEAST_ONCE).payload(b).send().get(5, TimeUnit.SECONDS);
  }

  @SafeVarargs
  final void readings(Map<String, Object>... items) throws Exception {
    publish("GW-T1", "readings", Map.of("messageNo", key(), "items", Arrays.asList(items)));
  }

  static void await(Supplier<Boolean> ok) throws InterruptedException {
    long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
    while (!ok.get()) {
      if (System.nanoTime() > end) throw new AssertionError("等了 10 秒没等到");
      Thread.sleep(50);
    }
  }

  ReadingsReceived nextReadings() throws InterruptedException {
    ReadingsReceived r = heard.readings.poll(10, TimeUnit.SECONDS);
    assertThat(r).isNotNull();
    return r;
  }

  static OffsetDateTime now() {
    return OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
  }

  // ———— 读数 ————

  @Test
  void 读数存好_换算_设备变在线_页面收到推送() throws Exception {
    Client c = boss();
    Socket s = new Socket();
    s.open(c, "[\"device\"]");
    s.next();
    OffsetDateTime at = now();
    readings(item("AC1.temp", 235, at), item("AC1.mode", "HEAT", at), item("没登记", 1, at));
    ReadingsReceived got = nextReadings();
    assertThat(got.items()).hasSize(2).allMatch(r -> !r.backfilled() && r.deviceId() == ac);

    JsonNode v = c.call("GET", "/devices/" + ac + "/latest", null).data();
    assertThat(v.get("displayStatusText").asString()).isEqualTo("在线");
    assertThat(v.at("/points/0/value").decimalValue()).isEqualByComparingTo("23.5");
    assertThat(v.at("/points/0/qualityText").asString()).isEqualTo("正常");
    assertThat(v.at("/points/1/text").asString()).isEqualTo("HEAT");
    assertThat(v.at("/points/1/value").isNull()).isTrue();
    assertThat(s.next()).contains("\"type\":\"state\"").contains("ONLINE").contains("在线");
    assertThat(db.queryForObject("SELECT online FROM gateways WHERE id = ?", Boolean.class, gatewayId)).isTrue();
  }

  @Test
  void 重发的不重复_补传的只进历史_旧数据不盖新数据() throws Exception {
    OffsetDateTime at = now();
    readings(item("AC1.temp", 200, at));
    nextReadings();
    readings(item("AC1.temp", 200, at)); // 同一条又来一次
    OffsetDateTime old = at.minusHours(3);
    readings(item("AC1.temp", 100, old), item("AC1.temp", 110, old.plusMinutes(1)));
    ReadingsReceived got = nextReadings(); // 重复的那条没有通知
    assertThat(got.items()).hasSize(2).allMatch(ReadingsReceived.Reading::backfilled);
    readings(item("AC1.temp", 190, at.minusSeconds(30))); // 晚到一点的
    nextReadings();
    assertThat(db.queryForObject("SELECT value_num FROM point_latest WHERE point_id = ?", BigDecimal.class, temp)).isEqualByComparingTo("20");
    assertThat(db.queryForObject("SELECT count(*) FROM point_readings WHERE point_id = ?", Integer.class, temp)).isEqualTo(4);
  }

  @Test
  void 只有补传数据的设备不算在线() throws Exception {
    readings(item("AC1.temp", 200, now().minusHours(2)));
    nextReadings();
    assertThat(boss().call("GET", "/devices/" + ac + "/latest", null).data().get("displayStatus").asString()).isEqualTo("UNKNOWN");
    assertThat(db.queryForObject("SELECT count(*) FROM point_latest WHERE point_id = ?", Integer.class, temp)).isZero();
  }

  @Test
  void 没测到存空_坏消息跳过_后面的照收() throws Exception {
    OffsetDateTime at = now();
    publish("GW-T1", "readings", "这不是 JSON");
    publish("GW-没登记", "readings", Map.of("items", List.of(item("AC1.temp", 1, at))));
    readings(item("AC1.temp", 5, at.plusHours(1)), item("AC1.temp", 5, at.minusDays(60)), item("AC1.temp", null, at),
        Map.of("address", "AC1.temp", "value", 3, "collectedAt", "昨天"));
    ReadingsReceived got = nextReadings();
    assertThat(got.items()).singleElement().satisfies(r -> {
      assertThat(r.value()).isNull();
      assertThat(r.quality()).isEqualTo("MISSING");
    });
    JsonNode v = boss().call("GET", "/devices/" + ac + "/latest", null).data();
    assertThat(v.at("/points/0/value").isNull()).isTrue();
    assertThat(v.at("/points/0/qualityText").asString()).isEqualTo("缺测");
    assertThat(v.get("displayStatus").asString()).isEqualTo("UNKNOWN"); // 没测到不算在线
  }

  @Test
  void 历史曲线_小时汇总_没数据的时段是空的() throws Exception {
    OffsetDateTime hour = now().truncatedTo(ChronoUnit.HOURS).minusHours(3);
    List<Map<String, Object>> items = new ArrayList<>();
    for (int i = 0; i < 60; i++) items.add(item("AC1.temp", 100 + i, hour.plusMinutes(i)));
    items.add(item("AC1.temp", 500, hour.plusHours(2)));
    publish("GW-T1", "readings", Map.of("items", items));
    nextReadings();
    ingest.rebuildHours();
    assertThat(mapper.dirtyHours()).isZero();

    Client c = boss();
    String range = "startAt=" + hour + "&endAt=" + hour.plusHours(3);
    JsonNode h = c.call("GET", "/points/" + temp + "/history?interval=hour&" + range, null).data();
    assertThat(h.get("items").size()).isEqualTo(3);
    assertThat(h.at("/items/0/min").decimalValue()).isEqualByComparingTo("10");
    assertThat(h.at("/items/0/max").decimalValue()).isEqualByComparingTo("15.9");
    assertThat(h.at("/items/0/avg").decimalValue()).isEqualByComparingTo("12.95");
    assertThat(h.at("/items/1/avg").isNull()).isTrue();
    assertThat(h.at("/items/1/qualityText").asString()).isEqualTo("缺测");
    assertThat(db.queryForObject("SELECT good_count || '/' || expected_count FROM point_hourly WHERE point_id = ? AND hour_start = ?",
        String.class, temp, hour)).isEqualTo("60/60");

    readings(item("AC1.temp", 900, hour.plusSeconds(30))); // 补传一条，这个小时要重算
    nextReadings();
    ingest.rebuildHours();
    assertThat(c.call("GET", "/points/" + temp + "/history?interval=hour&" + range, null).data().at("/items/0/max").decimalValue())
        .isEqualByComparingTo("90");

    try (ReadableWorkbook book = new ReadableWorkbook(new ByteArrayInputStream(c.raw("GET", "/devices/" + ac + "/readings/export", null).body()))) {
      List<Row> rows = book.getFirstSheet().read();
      assertThat(rows.stream().skip(1).map(r -> r.getCellText(1)).distinct()).hasSize(25); // 24 小时加正在走的这一小时
      assertThat(rows).anySatisfy(r -> assertThat(r.getCellText(4)).isEqualTo("90.0000")).anySatisfy(r -> {
        assertThat(r.getCellText(6)).isEqualTo("缺测");
        assertThat(r.getOptionalCell(2).map(x -> x.getValue()).orElse(null)).isNull();
      });
    }

    JsonNode m = c.call("GET", "/points/" + temp + "/history?interval=minute&" + range, null).data();
    assertThat(m.get("items").size()).isEqualTo(180);
    assertThat(m.at("/items/59/avg").decimalValue()).isEqualByComparingTo("15.9");
    assertThat(m.at("/items/60/avg").isNull()).isTrue();
    assertThat(c.call("GET", "/points/" + temp + "/history?interval=minute&startAt=" + hour.minusDays(3) + "&endAt=" + hour, null)
        .data().at("/fieldErrors/endAt").asString()).contains("24 小时");
  }

  // ———— 在线状态 ————

  @Test
  void 网关掉线生成一个事件_归档了还没连上再报_连上就恢复() throws Exception {
    readings(item("AC1.temp", 200, now()));
    nextReadings();
    gatewayAlarms.check();
    assertThat(db.queryForObject("SELECT count(*) FROM alarm_signals WHERE source = 'GATEWAY'", Integer.class)).isZero();
    db.update("UPDATE gateways SET last_seen_at = now() - interval '4 minutes'");
    states.refresh();
    gatewayAlarms.check();
    gatewayAlarms.check();
    Map<String, Object> e = db.queryForMap("SELECT id, title, category, level FROM events WHERE dedup_key LIKE 'GATEWAY:%'");
    assertThat(e).containsEntry("title", "网关掉线：测试网关（GW-T1）").containsEntry("category", "DEVICE");
    assertThat(db.queryForObject("SELECT content FROM event_timelines WHERE event_id = ?", String.class, e.get("id"))).contains("3 台设备");
    db.update("UPDATE events SET status = 'ARCHIVED', close_type = 'HANDLED', archived_at = now() WHERE id = ?", e.get("id"));
    gatewayAlarms.check();
    gatewayAlarms.check();
    assertThat(db.queryForObject("SELECT count(*) FROM events WHERE dedup_key LIKE 'GATEWAY:%'", Integer.class)).isEqualTo(2);
    readings(item("AC1.temp", 200, now()));
    nextReadings();
    gatewayAlarms.check();
    assertThat(db.queryForObject("SELECT count(*) FROM event_timelines WHERE action = '告警恢复'", Integer.class)).isEqualTo(1);
    assertThat(db.queryForObject("SELECT offline_signal_no IS NULL FROM gateways", Boolean.class)).isTrue();
  }

  @Test
  void 设备没声音是离线_网关断了是未知_告警和维修优先() throws Exception {
    readings(item("AC1.temp", 200, now()));
    nextReadings();
    db.update("UPDATE device_states SET last_collected_at = now() - interval '10 minutes' WHERE device_id = ?", ac);
    db.update("UPDATE gateways SET online_since = now() - interval '1 hour'");
    states.refresh();
    assertThat(status()).isEqualTo("OFFLINE");

    db.update("UPDATE gateways SET last_seen_at = now() - interval '4 minutes'");
    states.refresh();
    assertThat(status()).isEqualTo("UNKNOWN");
    JsonNode ba = boss().call("GET", "/subsystems", null).data().valueStream()
        .filter(x -> x.get("code").asString().equals("BA")).findFirst().orElseThrow();
    assertThat(ba.get("gatewayOnline").asBoolean()).isFalse();
    assertThat(ba.get("onlineCount").asInt()).isZero();

    control.changeOpenAlarms(ac, 1);
    assertThat(status()).isEqualTo("ALARM");
    control.changeOpenRepairs(ac, 1);
    assertThat(status()).isEqualTo("REPAIRING");
    readings(item("AC1.temp", 200, now()));
    nextReadings();
    assertThat(status()).isEqualTo("REPAIRING"); // 恢复上报也还在维修
    control.changeOpenRepairs(ac, -1);
    control.changeOpenAlarms(ac, -1);
    control.changeOpenAlarms(ac, -1); // 多减一次也不会变成负数
    assertThat(status()).isEqualTo("ONLINE");
  }

  String status() {
    return db.queryForObject("SELECT display_status FROM v_device_state WHERE device_id = ?", String.class, ac);
  }

  // ———— 指令 ————

  Reply command(Client c, long device, String command, Map<String, Object> params, String key) throws Exception {
    Map<String, Object> body = new java.util.HashMap<>(Map.of("command", command, "reason", "测试"));
    if (params != null) body.put("params", params);
    return c.call("POST", "/devices/" + device + "/commands", body, "Idempotency-Key", key);
  }

  void online() {
    db.update("UPDATE gateways SET online = true, last_seen_at = now(), online_since = now()");
  }

  @Test
  void 指令发到网关_收到回执才算成功_连点只发一次() throws Exception {
    online();
    Client c = boss();
    String k = key();
    Reply r = command(c, ac, "SET_TEMP", Map.of("tempC", 24), k);
    assertThat(r.code()).as(r.toString()).isZero();
    String no = r.data().get("commandNo").asString();
    assertThat(r.data().get("commandText").asString()).isEqualTo("设定温度 24℃");
    assertThat(command(c, ac, "SET_TEMP", Map.of("tempC", 24), k).data().get("commandNo").asString()).isEqualTo(no);

    JsonNode m = toDevice.poll(5, TimeUnit.SECONDS);
    assertThat(m.get("commandNo").asString()).isEqualTo(no);
    assertThat(m.get("pointCode").asString()).isEqualTo("IT-AC-1");
    assertThat(m.at("/params/tempC").asInt()).isEqualTo(24);
    assertThat(toDevice.poll(500, TimeUnit.MILLISECONDS)).isNull();
    await(() -> result(no).equals("SENT"));

    publish("GW-T1", "acks", Map.of("commandNo", no, "succeeded", true));
    CommandFinished f = heard.finished.poll(5, TimeUnit.SECONDS);
    assertThat(f.commandNo()).isEqualTo(no);
    assertThat(f.succeeded()).isTrue();
    JsonNode done = c.call("GET", "/device-commands/" + no, null).data();
    assertThat(done.get("statusText").asString()).isEqualTo("执行成功");
    assertThat(done.get("ackedAt").isNull()).isFalse();

    publish("GW-T1", "acks", Map.of("commandNo", no, "succeeded", false)); // 结果只定一次
    assertThat(heard.finished.poll(500, TimeUnit.MILLISECONDS)).isNull();
    assertThat(result(no)).isEqualTo("SUCCEEDED");
  }

  String result(String no) {
    return db.queryForObject("SELECT status FROM device_commands WHERE command_no = ?", String.class, no);
  }

  @Test
  void 设备拒绝_没回应_别的网关冒充() throws Exception {
    online();
    db.update("INSERT INTO gateways (code, name, subsystem_id, secret_hash, online) SELECT 'GW-T2', '另一个', id, 'x', true FROM subsystems WHERE code = 'BA'");
    Client c = boss();
    String a = command(c, ac, "POWER_OFF", null, key()).data().get("commandNo").asString();
    await(() -> result(a).equals("SENT"));
    publish("GW-T2", "acks", Map.of("commandNo", a, "succeeded", true));
    publish("GW-T1", "acks", Map.of("commandNo", a, "succeeded", false, "message", "设备正在检修"));
    assertThat(heard.finished.poll(5, TimeUnit.SECONDS).failReason()).isEqualTo("设备正在检修");

    String b = command(c, ac, "POWER_ON", null, key()).data().get("commandNo").asString();
    await(() -> result(b).equals("SENT"));
    commands.closeStale();
    assertThat(result(b)).isEqualTo("SENT"); // 还没到时间
    db.update("UPDATE device_commands SET sent_at = now() - interval '31 seconds' WHERE command_no = ?", b);
    commands.closeStale();
    assertThat(result(b)).isEqualTo("TIMEOUT");
    CommandFinished f = heard.finished.poll(5, TimeUnit.SECONDS);
    assertThat(f.succeeded()).isFalse();
    assertThat(f.failReason()).isEqualTo("设备没有回应");
  }

  @Test
  void 不该下的指令都拦住() throws Exception {
    online();
    Client c = boss();
    assertThat(command(c, breaker, "POWER_OFF", null, key()).message()).isEqualTo("供配电设备只能看，不能远程操作");
    assertThat(command(c, pcs, "STORAGE_PLAN", null, key()).message()).contains("供配电页");
    assertThat(command(c, ac, "OPEN_DOOR", null, key()).data().at("/fieldErrors/command").asString()).contains("不支持");
    assertThat(command(c, ac, "SET_TEMP", Map.of("tempC", 45), key()).data().at("/fieldErrors/params").asString())
        .isEqualTo("温度要在 16 到 30℃ 之间");
    assertThat(command(c, ac, "SET_TEMP", null, key()).code()).isEqualTo(40001);
    db.update("UPDATE devices SET controllable = false WHERE id = ?", ac);
    assertThat(command(c, ac, "POWER_ON", null, key()).code()).isEqualTo(40902);
    db.update("UPDATE devices SET controllable = true WHERE id = ?", ac);
    db.update("UPDATE gateways SET online = false");
    assertThat(command(c, ac, "POWER_ON", null, key()).message()).isEqualTo("网关离线，指令发不出去");
    assertThat(command(new Client().login("guard", PASSWORD), ac, "POWER_ON", null, key()).code()).isEqualTo(40301);
    assertThat(db.queryForObject("SELECT count(*) FROM device_commands", Integer.class)).isZero();
  }

  @Test
  void 储能计划由模块下发_参数原样带到_同一个编号只发一次() throws Exception {
    online();
    var plan = new DeviceControl.Command(pcs, "STORAGE_PLAN", Map.of("mode", "CHARGE", "powerKw", 200), "计划已确认",
        "STORAGE_PLAN", 7L, "plan-7");
    String no = control.send(plan);
    assertThat(control.send(plan)).isEqualTo(no);
    assertThat(toDevice.poll(5, TimeUnit.SECONDS).at("/params/mode").asString()).isEqualTo("CHARGE");
    publish("GW-T1", "acks", Map.of("commandNo", no, "succeeded", true));
    CommandFinished f = heard.finished.poll(5, TimeUnit.SECONDS);
    assertThat(f.sourceType()).isEqualTo("STORAGE_PLAN");
    assertThat(f.sourceId()).isEqualTo(7L);
    assertThatThrownBy(() -> control.send(new DeviceControl.Command(ac, "SET_TEMP", Map.of("tempC", 20), "x", null, null, "plan-7")))
        .hasMessageContaining("内容改过了");
  }

  // ———— 过闸和识别 ————

  @Test
  void 过闸和识别结果检查后通知别的模块() throws Exception {
    String at = now().toString();
    publish("GW-T1", "passages", Map.of("items", List.of(
        Map.of("recordNo", "1", "gateCode", "G1", "direction", "上", "subjectType", "PERSON", "method", "CARD", "result", "PASSED", "passedAt", at),
        Map.of("recordNo", "2", "gateCode", "G1", "direction", "IN", "subjectType", "PERSON", "method", "CARD", "result", "PASSED",
            "personNo", "E001", "passedAt", at))));
    PassageReceived p = (PassageReceived) heard.records.poll(5, TimeUnit.SECONDS);
    assertThat(p.recordNo()).isEqualTo("2"); // 方向不对的那条没收
    assertThat(p.source()).isEqualTo("GW-T1");
    assertThat(p.plateNo()).isNull();

    publish("GW-T1", "recognitions", Map.of("items", List.of(
        Map.of("recordNo", "r1", "cameraChannelNo", "CH1", "algorithmCode", "SMOKE_FIRE", "resultCode", "FIRE", "confidencePct", 91.5,
            "box", List.of(0.1, 0.2, 0.3, 0.4), "capturedAt", at))));
    RecognitionReceived r = (RecognitionReceived) heard.records.poll(5, TimeUnit.SECONDS);
    assertThat(r.confidencePct()).isEqualByComparingTo("91.5");
    assertThat(r.box()).hasSize(4);
  }

  // ———— 抓拍图 ————

  static String jpeg(int size) throws Exception {
    BufferedImage image = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
    var out = new ByteArrayOutputStream();
    ImageIO.write(image, "jpg", out);
    return Base64.getEncoder().encodeToString(out.toByteArray());
  }

  Map<String, Object> seen(String no, String snapshot) {
    return Map.of("recordNo", no, "cameraChannelNo", "IT-CAM-1", "algorithmCode", "IT-ALGO", "resultCode", "PERSON", "capturedAt",
        now().toString(), "snapshot", snapshot);
  }

  @Test
  void 抓拍图存好挂到摄像机_坏的太大的只收记录_重发不多存() throws Exception {
    long camera = db.queryForObject("INSERT INTO cameras (device_id, channel_no) VALUES (?, 'IT-CAM-1') RETURNING id", Long.class,
        device("IT-CAM-1", "CAMERA", "SECURITY", false));
    long algorithm = db.queryForObject("INSERT INTO ai_algorithms (code, name, threshold, enabled) VALUES ('IT-ALGO', '测试算法', 0.8, true) "
        + "RETURNING id", Long.class);
    db.update("INSERT INTO camera_algorithms (camera_id, algorithm_id) VALUES (?, ?)", camera, algorithm);
    String good = jpeg(64);
    byte[] big = Arrays.copyOf(Base64.getDecoder().decode(good), Snapshots.MAX_BYTES + 1);
    publish("GW-T1", "recognitions", Map.of("items", List.of(seen("ok", good))));
    publish("GW-T1", "recognitions", Map.of("items", List.of(seen("ok", good), seen("不是base64", "%%%"),
        seen("不是图", Base64.getEncoder().encodeToString("你好".getBytes())), seen("截断", good.substring(0, 40)))));
    publish("GW-T1", "recognitions", Map.of("items", List.of(seen("太大", Base64.getEncoder().encodeToString(big)))));

    await(() -> count("recognition_records") == 5);
    assertThat(db.queryForList("SELECT source_record_no FROM recognition_records WHERE snapshot_file_id IS NOT NULL", String.class))
        .containsExactly("GW-T1:ok");
    Map<String, Object> f = db.queryForMap("SELECT * FROM files WHERE file_name = 'IT-CAM-1.jpg'"); // 只有一份
    assertThat(f.get("biz_type")).isEqualTo("camera_snapshot");
    assertThat(f.get("biz_id")).isEqualTo(camera);
    assertThat(f.get("uploaded_by")).isNull();
    assertThat(boss().raw("GET", "/files/" + f.get("id"), null).body()).isEqualTo(Base64.getDecoder().decode(good));
  }

  @Test
  void 记录不会存的_图也不存() throws Exception {
    long camera = db.queryForObject("INSERT INTO cameras (device_id, channel_no) VALUES (?, 'IT-CAM-1') RETURNING id", Long.class,
        device("IT-CAM-1", "CAMERA", "SECURITY", false));
    db.update("INSERT INTO ai_algorithms (code, name, threshold, enabled) VALUES ('IT-ALGO', '测试算法', 0.8, false)");
    String image = jpeg(64);
    int before = count("files");
    Runnable report = () -> {
      heard.records.clear();
      try {
        publish("GW-T1", "recognitions", Map.of("items", List.of(seen(key(), image))));
        assertThat(heard.records.poll(5, TimeUnit.SECONDS)).isInstanceOf(RecognitionReceived.class);
      } catch (Exception e) {
        throw new AssertionError(e);
      }
    };
    db.update("INSERT INTO camera_algorithms (camera_id, algorithm_id) SELECT ?, id FROM ai_algorithms WHERE code = 'IT-ALGO'", camera);
    report.run(); // 算法停用
    db.update("UPDATE ai_algorithms SET enabled = true WHERE code = 'IT-ALGO'");
    db.update("DELETE FROM camera_algorithms");
    report.run(); // 没给这台摄像机开
    db.update("DELETE FROM cameras");
    report.run(); // 摄像机没登记
    assertThat(count("files")).isEqualTo(before);
    assertThat(count("recognition_records")).isZero();
  }

  @Test
  void 存储没响应时识别记录照收_先歇一会儿再存图() throws Exception {
    FileService broken = mock(FileService.class);
    when(broken.save(any(), any(), any(), any(), any(), any())).thenThrow(new BizException(ErrorCode.UPSTREAM_DOWN, "附件存储没有响应"));
    Snapshots s = new Snapshots(broken, (source, no, camera, algorithm, result) -> true);
    JsonNode image = JSON.readTree(JSON.writeValueAsString(jpeg(8)));
    assertThat(s.save("GW-T1", "1", "CH", "A", "PERSON", now(), image)).isNull();
    assertThat(s.save("GW-T1", "2", "CH", "A", "PERSON", now(), image)).isNull();
    verify(broken, times(1)).save(any(), any(), any(), any(), any(), any());
  }

  // ———— 算法服务的预测和削峰方案 ————

  /** 改掉一项，null 是去掉这一项。 */
  static Map<String, Object> with(Map<String, Object> base, String field, Object value) {
    Map<String, Object> m = new HashMap<>(base);
    if (value == null) m.remove(field);
    else m.put(field, value);
    return m;
  }

  int count(String table) {
    return db.queryForObject("SELECT count(*) FROM " + table, Integer.class);
  }

  @Test
  void 预测存到负荷和离园两张表_重发不重复_坏的不收() throws Exception {
    OffsetDateTime at = now().truncatedTo(ChronoUnit.HOURS).plusHours(1);
    Map<String, Object> load = Map.of("batchNo", "L1", "kind", "LOAD", "modelName", "负荷模型", "generatedAt", now().toString(),
        "points", List.of(Map.of("time", at.toString(), "value", 812.5), Map.of("time", at.plusMinutes(15).toString(), "value", 905)));
    List<Object> many = new ArrayList<>();
    for (int i = 0; i <= 1500; i++) many.add(Map.of("time", at.plusMinutes(i).toString(), "value", 1));
    List<Map<String, Object>> bad = List.of(with(load, "kind", "WEATHER"), with(load, "batchNo", null), with(load, "points", List.of()),
        with(load, "points", many), with(load, "generatedAt", now().plusHours(1).toString()),
        with(load, "points", List.of(Map.of("time", "2026-12-30T08:00:00", "value", 1))),
        with(load, "points", List.of(Map.of("time", at.toString(), "value", -1))),
        with(load, "points", List.of(Map.of("time", at.toString(), "value", "多"))),
        with(load, "points", List.of(Map.of("time", at.toString()))),
        with(load, "points", List.of(Map.of("time", at.toString(), "value", 1), Map.of("time", at.toString(), "value", 2))));
    List<Object> items = new ArrayList<>();
    for (var b : bad) items.add(b.containsKey("batchNo") ? with(b, "batchNo", "BAD") : b);
    items.add(load);
    items.add(load);
    items.add(with(with(load, "batchNo", "P1"), "kind", "PEOPLE_LEAVE"));
    items.add(with(with(load, "batchNo", "P1"), "kind", "CAR_LEAVE"));
    publish("GW-T1", "forecasts", Map.of("messageNo", key(), "items", items));

    await(() -> count("leave_forecasts") == 4);
    assertThat(db.queryForList("SELECT DISTINCT batch_no FROM load_forecasts", String.class)).containsExactly("L1");
    assertThat(count("load_forecasts")).isEqualTo(2);
    assertThat(db.queryForObject("SELECT max(forecast_kw) FROM load_forecasts", BigDecimal.class)).isEqualByComparingTo("905");
    assertThat(db.queryForList("SELECT DISTINCT subject_type FROM leave_forecasts ORDER BY 1", String.class)).containsExactly("PERSON", "VEHICLE");
    assertThat(db.queryForObject("SELECT min(forecast_count) FROM leave_forecasts", Integer.class)).isEqualTo(813);
  }

  Map<String, Object> strategy(String no, Map<String, Object> action) {
    return Map.of("strategyNo", no, "modelName", "削峰模型", "title", "午后错峰", "startAt", now().toString(), "endAt", now().plusHours(1).toString(),
        "forecastPeakKw", 940.5, "expectedCutKw", 30, "actions", List.of(action));
  }

  @Test
  void 削峰方案等人采纳才下发_有一步不能执行就整个不收() throws Exception {
    online();
    Map<String, Object> cooler = Map.of("pointCode", "IT-AC-1", "command", "SET_TEMP", "params", Map.of("tempC", 20), "action", "温度设定调到 20 ℃", "cutKw", 30);
    Map<String, Object> good = strategy("S1", cooler);
    Map<String, Object> bad = strategy("BAD", cooler);
    publish("GW-T1", "strategies", Map.of("messageNo", key(), "items", List.of(
        strategy("BAD", with(cooler, "pointCode", "没有这台")), strategy("BAD", with(cooler, "command", "OPEN_DOOR")),
        strategy("BAD", with(cooler, "command", "STOP")), strategy("BAD", with(cooler, "params", Map.of("tempC", 45))),
        strategy("BAD", with(cooler, "params", "20")), strategy("BAD", with(cooler, "cutKw", -1)), strategy("BAD", with(cooler, "action", null)),
        strategy("BAD", Map.of("pointCode", "IT-CAB-1", "command", "POWER_OFF", "action", "分闸")),
        strategy("BAD", Map.of("pointCode", "IT-PCS-1", "command", "STORAGE_PLAN", "action", "放电")),
        with(bad, "actions", List.of(cooler, cooler)), with(bad, "actions", List.of()),
        with(bad, "endAt", now().minusHours(1).toString()), with(bad, "startAt", now().plusHours(2).toString()),
        with(bad, "startAt", "2026-12-30 08:00"), good, good)));

    await(() -> count("peak_strategies") > 0);
    Client c = boss();
    JsonNode s = c.call("GET", "/energy/strategies", null).data().get("items");
    assertThat(s.size()).isEqualTo(1);
    assertThat(s.at("/0/statusText").asString()).isEqualTo("待采纳");
    assertThat(s.at("/0/limitKw").asInt()).isEqualTo(900);
    assertThat(s.at("/0/actions/0/action").asString()).isEqualTo("温度设定调到 20 ℃");
    assertThat(db.queryForObject("SELECT source || source_no || model_name_snapshot FROM peak_strategies", String.class)).isEqualTo("GW-T1S1削峰模型");
    assertThat(toDevice.poll(1, TimeUnit.SECONDS)).isNull();
    assertThat(count("device_commands")).isZero();

    Reply r = c.call("POST", "/energy/strategies/" + s.at("/0/id").asString() + "/adopt", Map.of(), "Idempotency-Key", key());
    assertThat(r.code()).as(r.toString()).isZero();
    JsonNode sent = toDevice.poll(5, TimeUnit.SECONDS);
    assertThat(sent.at("/params/tempC").asInt()).isEqualTo(20);
    publish("GW-T1", "acks", Map.of("commandNo", sent.get("commandNo").asString(), "succeeded", true));
    await(() -> db.queryForObject("SELECT actions -> 0 ->> 'status' FROM peak_strategies", String.class).equals("SUCCEEDED"));

    // 采纳后又重发一次，还是这一个方案
    publish("GW-T1", "strategies", Map.of("items", List.of(good, strategy("S2", cooler))));
    await(() -> count("peak_strategies") == 2);
    assertThat(db.queryForObject("SELECT status FROM peak_strategies WHERE source_no = 'S1'", String.class)).isNotEqualTo("SUGGESTED");
  }

  @Test
  void 诊断结果写到设备上_晚到的旧结果不盖新的_坏的不收() throws Exception {
    db.update("UPDATE devices SET is_key = true WHERE id = ?", ac);
    Map<String, Object> bad = Map.of("pointCode", "IT-AC-1", "healthScore", 62.46, "conclusion", "风机电流偏大，检查皮带", "diagnosedAt", now().toString());
    publish("GW-T1", "diagnoses", Map.of("messageNo", key(), "items", List.of(
        with(bad, "pointCode", "没有这台"), with(bad, "pointCode", null), with(bad, "healthScore", 100.1), with(bad, "healthScore", -1),
        with(bad, "healthScore", "好"), with(bad, "healthScore", null), with(bad, "conclusion", "长".repeat(201)),
        with(bad, "diagnosedAt", now().plusHours(1).toString()), with(bad, "diagnosedAt", null),
        with(bad, "diagnosedAt", now().minusMinutes(5).toString()),
        with(with(bad, "diagnosedAt", now().minusHours(1).toString()), "healthScore", 99), with(bad, "pointCode", "IT-PCS-1"))));
    // 同一条消息按顺序处理，最后一条存好了，前面的也都处理过了
    await(() -> db.queryForObject("SELECT health_score IS NOT NULL FROM devices WHERE id = ?", Boolean.class, pcs));

    Client c = boss();
    JsonNode d = c.call("GET", "/devices/" + ac, null).data();
    assertThat(d.get("healthScore").decimalValue()).isEqualByComparingTo("62.5");
    assertThat(d.get("healthNote").asString()).isEqualTo("风机电流偏大，检查皮带");
    assertThat(OffsetDateTime.parse(d.get("healthScoredAt").asString())).isBefore(OffsetDateTime.now().minusMinutes(4));
    JsonNode key = c.call("GET", "/devices/key", null).data().valueStream().filter(k -> k.get("id").asLong() == ac).findFirst().orElseThrow();
    assertThat(key.get("healthNote").asString()).isEqualTo("风机电流偏大，检查皮带");

    // 修好了，新结果不带话，旧的话要清掉
    publish("GW-T1", "diagnoses", Map.of("items", List.of(with(with(bad, "conclusion", null), "healthScore", 95))));
    await(() -> db.queryForObject("SELECT health_score FROM devices WHERE id = ?", BigDecimal.class, ac).intValue() == 95);
    assertThat(c.call("GET", "/devices/" + ac, null).data().get("healthNote").isNull()).isTrue();
  }

  // ———— 网关 ————

  @Test
  void 网关密钥只给一次_重置后旧的失效_只能管自己的主题() throws Exception {
    Client c = boss();
    Reply made = c.call("POST", "/gateways", Map.of("code", "GW-NEW", "name", "新网关", "subsystemCode", "FIRE"));
    String secret = made.data().get("secret").asString();
    String id = made.data().at("/gateway/id").asString();
    assertThat(c.call("GET", "/gateways", null).toString()).doesNotContain(secret).doesNotContain("secretHash");
    assertThat(c.call("POST", "/gateways", Map.of("code", "GW-NEW", "name", "重复", "subsystemCode", "FIRE")).code()).isEqualTo(40903);

    JsonNode ok = login("GW-NEW", secret);
    assertThat(ok.get("result").asString()).isEqualTo("allow");
    assertThat(ok.toString()).contains("park/GW-NEW/readings").contains("park/GW-NEW/forecasts").contains("park/GW-NEW/strategies").contains("park/GW-NEW/diagnoses").contains("\"deny\"").doesNotContain("GW-T1");
    assertThat(login("GW-NEW", "猜的").get("result").asString()).isEqualTo("deny");
    assertThat(login("park-server", "server-pass").toString()).contains("park/#");
    assertThat(login("park-server", "x").get("result").asString()).isEqualTo("deny");

    String next = c.call("POST", "/gateways/" + id + "/reset-secret", null).data().get("secret").asString();
    assertThat(login("GW-NEW", secret).get("result").asString()).isEqualTo("deny");
    assertThat(login("GW-NEW", next).get("result").asString()).isEqualTo("allow");

    assertThat(c.call("DELETE", "/gateways/" + gatewayId, null).message()).contains("还有测点");
    assertThat(c.call("DELETE", "/gateways/" + id, null).code()).isZero();
    assertThat(login("GW-NEW", next).get("result").asString()).isEqualTo("deny");
    assertThat(new Client().login("guard", PASSWORD).call("GET", "/gateways", null).code()).isEqualTo(40301);
    assertThat(db.queryForObject("SELECT count(*) FROM operation_logs WHERE detail LIKE '%' || ? || '%'", Integer.class, secret)).isZero();
  }

  JsonNode login(String user, String password) throws Exception {
    return JSON.readTree(new Client().raw("POST", "/mqtt/login", Map.of("username", user, "password", password)).body());
  }

  @Test
  void 连接断了自己重连_断开时的读数不丢() throws Exception {
    // 冒用平台的编号连一下，把平台挤掉，收到的消息不确认；平台重连后应当重新收到
    Mqtt5AsyncClient other = Mqtt5Client.builder().identifier("park-server").serverHost(EMQX.getHost())
        .serverPort(EMQX.getMappedPort(1883)).buildAsync();
    BlockingQueue<Object> taken = new LinkedBlockingQueue<>();
    other.publishes(MqttGlobalPublishFilter.ALL, taken::add, true);
    other.connectWith().cleanStart(false).sessionExpiryInterval(3600).send().get(5, TimeUnit.SECONDS);
    readings(item("AC1.temp", 211, now()));
    assertThat(nextReadings().items().getFirst().value()).isEqualByComparingTo("21.1");

    // 消息服务把会话也清了，重连后要重新订阅
    await(() -> link.connected());
    EMQX.execInContainer("emqx", "ctl", "clients", "kick", "park-server");
    await(() -> !link.connected());
    await(() -> link.connected());
    for (int i = 0; i < 10 && heard.readings.isEmpty(); i++) {
      readings(item("AC1.temp", 212, now()));
      Thread.sleep(500);
    }
    assertThat(nextReadings().items().getFirst().value()).isEqualByComparingTo("21.2");
    // 重连也要带账号，不然正式环境的消息服务不让进
    assertThat(EMQX.execInContainer("emqx", "ctl", "clients", "show", "park-server").getStdout()).contains("username=park-server");
  }
}
