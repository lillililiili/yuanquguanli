package com.hengyuan.park.m06energy;

import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.Place;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.m06energy.EnergyTypes.Scope;
import com.hengyuan.park.m06energy.Tables.Meter;
import com.hengyuan.park.m06energy.Tables.MeterMapper;
import com.hengyuan.park.m06energy.Tables.UsageMapper;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/** 收电表的累计读数，算每小时、每天的用电量。补传的旧数据会让对应的小时和天重算。 */
@Component
class EnergyCollector {
  private static final Logger log = LoggerFactory.getLogger(EnergyCollector.class);
  private static final Duration AHEAD = Duration.ofMinutes(5);
  /** 一次写库的行数，断网补传可能一下来几万条。 */
  private static final int BATCH = 500;
  private static final Duration KEEP_SLOTS = Duration.ofDays(2);

  private final MeterMapper meters;
  private final UsageMapper usage;
  private final AssetDirectory assets;
  private final JsonMapper json;
  private final TransactionTemplate tx;

  EnergyCollector(MeterMapper meters, UsageMapper usage, AssetDirectory assets, JsonMapper json, TransactionTemplate tx) {
    this.meters = meters;
    this.usage = usage;
    this.assets = assets;
    this.json = json;
    this.tx = tx;
  }

  private record Hour(long meterId, OffsetDateTime hour) {}

  private record Slot(long meterId, OffsetDateTime start) {}

  private static final class Span {
    Reading first;
    Reading last;
  }

  /** 出错不能连累读数入库。 */
  @EventListener
  void on(ReadingsReceived e) {
    try {
      tx.executeWithoutResult(s -> collect(e.items()));
    } catch (RuntimeException ex) {
      log.error("用电统计没做成，这批 {} 条读数没算进去", e.items().size(), ex);
    }
  }

  @Scheduled(fixedDelay = 3_600_000, initialDelay = 60_000)
  void purge() {
    usage.deleteSlots(OffsetDateTime.now().minus(KEEP_SLOTS));
  }

  private void collect(List<Reading> items) {
    Map<Long, Meter> byPoint = meters.connected().stream().collect(Collectors.toMap(m -> m.pointId, Function.identity()));
    OffsetDateTime latestAllowed = OffsetDateTime.now().plus(AHEAD);
    Map<Hour, Span> spans = new HashMap<>();
    Map<Long, Meter> used = new HashMap<>();
    Map<Slot, Reading> slots = new HashMap<>();
    OffsetDateTime keepFrom = OffsetDateTime.now().minus(KEEP_SLOTS);
    for (Reading r : items) {
      Meter m = byPoint.get(r.pointId());
      if (m == null || r.value() == null || r.value().signum() < 0 || "MISSING".equals(r.quality())
          || r.collectedAt().isAfter(latestAllowed)) continue;
      used.put(m.id, m);
      OffsetDateTime hour = r.collectedAt().withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.HOURS);
      Span s = spans.computeIfAbsent(new Hour(m.id, hour), k -> new Span());
      if (s.first == null || r.collectedAt().isBefore(s.first.collectedAt())) s.first = r;
      if (s.last == null || !r.collectedAt().isBefore(s.last.collectedAt())) s.last = r;
      if ((m.scope == Scope.BUILDING || m.scope == Scope.FLOOR) && r.collectedAt().isAfter(keepFrom)) {
        slots.merge(new Slot(m.id, EnergyReadings.slot(r.collectedAt())), r,
            (a, b) -> b.collectedAt().isBefore(a.collectedAt()) ? a : b);
      }
    }
    if (spans.isEmpty()) return;
    List<Map<String, Object>> ends = slots.entrySet().stream().map(x -> Map.<String, Object>of("m", x.getKey().meterId(),
        "slot", x.getKey().start().toString(), "v", x.getValue().value(), "t", x.getValue().collectedAt().toString())).toList();
    for (int i = 0; i < ends.size(); i += BATCH) {
      usage.mergeSlots(json.writeValueAsString(ends.subList(i, Math.min(ends.size(), i + BATCH))));
    }
    Map<Long, String> buildings = new HashMap<>();
    List<Map<String, Object>> rows = spans.entrySet().stream().map(x -> row(x.getKey(), x.getValue(), used, buildings)).toList();
    for (int i = 0; i < rows.size(); i += BATCH) {
      usage.mergeHours(json.writeValueAsString(rows.subList(i, Math.min(rows.size(), i + BATCH))));
    }
    // 小时全写完再算，用电量要看上一小时
    for (int i = 0; i < rows.size(); i += BATCH) {
      usage.countHours(json.writeValueAsString(rows.subList(i, Math.min(rows.size(), i + BATCH))));
    }
    for (int i = 0; i < rows.size(); i += BATCH) {
      usage.countDays(json.writeValueAsString(rows.subList(i, Math.min(rows.size(), i + BATCH))));
    }
  }

  private Map<String, Object> row(Hour h, Span s, Map<Long, Meter> used, Map<Long, String> buildings) {
    Meter m = used.get(h.meterId());
    Map<String, Object> row = new HashMap<>();
    row.put("m", m.id);
    row.put("hour", h.hour().toString());
    row.put("category", m.category == null ? null : m.category.name());
    row.put("building_id", m.buildingId);
    row.put("building_name", m.buildingId == null ? null : buildings.computeIfAbsent(m.buildingId, id -> {
      Place p = assets.place(id, null, null);
      return p == null ? "" : p.buildingName();
    }));
    row.put("v0", s.first.value());
    row.put("t0", s.first.collectedAt().toString());
    row.put("v1", s.last.value());
    row.put("t1", s.last.collectedAt().toString());
    return row;
  }
}
