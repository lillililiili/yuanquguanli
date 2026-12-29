package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m03iot.Codes.Quality;
import com.hengyuan.park.m03iot.IotMapper.PointKey;
import com.hengyuan.park.m03iot.IotMapper.State;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 把网关发来的一批读数存好，再通知别的模块。 */
@Service
class ReadingIngest {
  private static final Logger log = LoggerFactory.getLogger(ReadingIngest.class);
  /** 采集时间比现在早这么多，就算断网后补传的。 */
  static final Duration LATE = Duration.ofMinutes(5);
  /** 设备时钟最多快这么多，再快就是时钟错了，不收。 */
  static final Duration FAST = Duration.ofMinutes(5);
  /** 太久以前的不收，多半是设备时钟错了。 */
  static final Duration OLDEST = Duration.ofDays(35);
  private static final BigDecimal MAX = new BigDecimal("999999999999");

  /** 存库用的一行，字段名和 IotMapper.ROWS 对应。 */
  record Row(long pointId, long deviceId, String collectedAt, BigDecimal valueNum, String valueText, String quality,
      boolean live) {}

  private record Slot(long pointId, Instant at) {}

  private final IotMapper mapper;
  private final DeviceStates states;
  private final JsonMapper json;
  private final TransactionTemplate tx;
  private final ApplicationEventPublisher events;
  private final Set<LocalDate> partitions = ConcurrentHashMap.newKeySet();
  private final Set<String> warned = ConcurrentHashMap.newKeySet();

  ReadingIngest(IotMapper mapper, DeviceStates states, JsonMapper json, TransactionTemplate tx,
      ApplicationEventPublisher events) {
    this.mapper = mapper;
    this.states = states;
    this.json = json;
    this.tx = tx;
    this.events = events;
  }

  /** @param items 消息里的 items。格式不对的那条跳过，其余照存 */
  void accept(long gatewayId, String gatewayCode, JsonNode items) {
    OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    List<String> addresses = new ArrayList<>();
    for (JsonNode i : items) if (i.path("address").isString()) addresses.add(i.get("address").asString());
    Map<String, PointKey> points = addresses.isEmpty() ? Map.of()
        : mapper.points(gatewayId, addresses.stream().distinct().toList()).stream()
            .collect(Collectors.toMap(PointKey::address, p -> p));

    // 同一批里同一测点、同一时刻发了两次，留后一次
    Map<Slot, ReadingsReceived.Reading> batch = new HashMap<>();
    for (JsonNode i : items) {
      ReadingsReceived.Reading r = read(gatewayCode, i, points, now);
      if (r != null) batch.put(new Slot(r.pointId(), r.collectedAt().toInstant()), r);
    }
    batch.values().stream().map(r -> r.collectedAt().atZoneSameInstant(JsonConfig.BEIJING).toLocalDate()).distinct()
        .filter(d -> !partitions.contains(d)).forEach(this::ensurePartition);

    List<ReadingsReceived.Reading> saved = new ArrayList<>();
    tx.executeWithoutResult(t -> {
      mapper.gatewaySeen(gatewayId, now);
      if (batch.isEmpty()) return;
      String rows = json.writeValueAsString(batch.values().stream().map(r -> new Row(r.pointId(), r.deviceId(),
          r.collectedAt().toString(), r.value(), r.text(), r.quality(), !r.backfilled())).toList());
      for (IotMapper.Inserted x : mapper.insertReadings(rows, now)) {
        ReadingsReceived.Reading r = batch.get(new Slot(x.pointId(), x.collectedAt().toInstant()));
        if (r != null) saved.add(r);
      }
      if (saved.isEmpty()) return; // 整批都收过了
      mapper.markHours(rows);
      mapper.saveLatest(rows, now);
      List<State> changed = mapper.markOnline(rows, gatewayId);
      states.push(changed);
    });
    // 放在事务外面发。在提交回调里发的话，收的人自己开的事务不会生效
    if (saved.isEmpty()) return;
    try {
      events.publishEvent(new ReadingsReceived(List.copyOf(saved)));
    } catch (RuntimeException e) {
      log.error("读数已经存好，但有模块处理时出错", e);
    }
  }

  void ensurePartition(LocalDate day) {
    mapper.ensurePartition(day);
    partitions.add(day);
  }

  private ReadingsReceived.Reading read(String gateway, JsonNode i, Map<String, PointKey> points, OffsetDateTime now) {
    String address = i.path("address").asString("");
    PointKey p = points.get(address);
    if (p == null) return skip(gateway, address, "没有登记这个测点地址");
    OffsetDateTime at;
    try {
      at = OffsetDateTime.parse(i.path("collectedAt").asString("")).withOffsetSameInstant(ZoneOffset.UTC)
          .truncatedTo(ChronoUnit.MILLIS);
    } catch (DateTimeParseException e) {
      return skip(gateway, address, "采集时间要带时区，例 2026-12-29T14:30:00+08:00");
    }
    if (at.isAfter(now.plus(FAST))) return skip(gateway, address, "采集时间比平台快 5 分钟以上，请校准时钟");
    if (at.isBefore(now.minus(OLDEST))) return skip(gateway, address, "采集时间超过 35 天，请校准时钟");

    JsonNode v = i.path("value");
    String quality = i.path("quality").asString("GOOD");
    BigDecimal num = null;
    String text = null;
    if (v.isNumber()) num = v.decimalValue();
    else if (v.isBoolean()) num = v.booleanValue() ? BigDecimal.ONE : BigDecimal.ZERO;
    else if (v.isString() && !v.asString().isBlank()) text = v.asString().strip();
    if (num != null) num = num.multiply(p.scale()).setScale(4, RoundingMode.HALF_UP);
    if (num != null && num.abs().compareTo(MAX) >= 0) num = null; // 存不下的数肯定是坏值
    if (text != null && text.length() > 60) text = text.substring(0, 60);
    boolean known = false;
    for (Quality q : Quality.values()) known |= q.name().equals(quality);
    if (!known || (num == null && text == null)) quality = Quality.MISSING.name();
    if (quality.equals(Quality.MISSING.name())) {
      num = null;
      text = null;
    }
    // 采集周期长的测点，晚一个周期也算正常
    Duration late = LATE.compareTo(Duration.ofSeconds(p.sampleSeconds())) > 0 ? LATE : Duration.ofSeconds(p.sampleSeconds());
    return new ReadingsReceived.Reading(p.id(), p.deviceId(), p.code(), num, text, quality, at, at.isBefore(now.minus(late)));
  }

  /** 同一个问题只记一次，不刷屏。 */
  private ReadingsReceived.Reading skip(String gateway, String address, String why) {
    if (warned.size() < 1000 && warned.add(gateway + " " + address + " " + why)) {
      log.warn("网关 {} 的读数没有存，地址 {}：{}", gateway, address, why);
    }
    return null;
  }

  /**
   * 重算有新数据的小时，一次最多 5000 条。先取走再另发一条语句统计，这样能看到取之前刚存完的读数。
   * @return 算了几条
   */
  int rebuildHours() {
    Integer n = tx.execute(t -> {
      List<IotMapper.Hour> hours = mapper.takeDirtyHours();
      if (hours.isEmpty()) return 0;
      mapper.saveHours(json.writeValueAsString(hours.stream()
          .map(h -> Map.of("pointId", h.pointId(), "hourStart", h.hourStart().toString())).toList()));
      return hours.size();
    });
    return n == null ? 0 : n;
  }

  /** 读数按天分表，提前建好今天和后两天的。 */
  void prepareDays() {
    LocalDate today = LocalDate.now(JsonConfig.BEIJING);
    for (int i = 0; i < 3; i++) ensurePartition(today.plusDays(i));
    partitions.removeIf(d -> d.isBefore(today.minusDays(40)));
  }
}
