package com.hengyuan.park.m07power;

import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m07power.PowerTypes.Metric;
import com.hengyuan.park.m07power.PowerTypes.NodeType;
import com.hengyuan.park.m07power.Tables.MapRow;
import com.hengyuan.park.m07power.Tables.NodeMapper;
import com.hengyuan.park.m07power.Tables.NodeRow;
import com.hengyuan.park.m07power.Tables.RollupMapper;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 收读数：更新每个元件的最新值，算每分钟的园区功率、变压器小时表、电能质量。 */
@Component
class PowerCollector {
  private static final Logger log = LoggerFactory.getLogger(PowerCollector.class);
  /** 设备时钟快太多的读数不要，否则后面真的读数都算旧的。 */
  private static final Duration AHEAD = Duration.ofMinutes(5);

  private final NodeMapper nodes;
  private final RollupMapper rollup;
  private final JsonMapper json;
  private final PushHub push;
  private final TransactionTemplate tx;
  private final ApplicationEventPublisher events;

  PowerCollector(NodeMapper nodes, RollupMapper rollup, JsonMapper json, PushHub push, TransactionTemplate tx,
      ApplicationEventPublisher events) {
    this.nodes = nodes;
    this.rollup = rollup;
    this.json = json;
    this.push = push;
    this.tx = tx;
    this.events = events;
  }

  record Part(BigDecimal v, DataQuality q) {}

  /** 这里出错不能连累读数入库，也不能耽误别的模块。 */
  @EventListener
  void on(ReadingsReceived e) {
    try {
      List<LoadMeasured> loads = tx.execute(s -> collect(e.items()));
      loads.forEach(events::publishEvent);
    } catch (RuntimeException ex) {
      log.error("供配电汇总没做成，这批 {} 条读数没算进去", e.items().size(), ex);
    }
  }

  /** 返回这批算出来的园区负荷，不含补传的。 */
  private List<LoadMeasured> collect(List<Reading> items) {
    Map<Long, List<MapRow>> byPoint = nodes.maps().stream().collect(Collectors.groupingBy(MapRow::pointId));
    OffsetDateTime latestAllowed = OffsetDateTime.now().plus(AHEAD);
    List<Reading> mine = items.stream()
        .filter(r -> byPoint.containsKey(r.pointId()) && r.collectedAt().isBefore(latestAllowed))
        .sorted(Comparator.comparing(Reading::collectedAt).thenComparing(Reading::pointId)).toList();
    if (mine.isEmpty()) return List.of();

    // 同一批里一个量可能有几条，最新值只写最后一条，按 id 顺序写，几批同时来不会互相等死
    TreeMap<Long, Object[]> latest = new TreeMap<>();
    TreeMap<OffsetDateTime, Map<String, Part>> minutes = new TreeMap<>();
    Set<OffsetDateTime> live = new HashSet<>();
    for (Reading r : mine) {
      for (MapRow m : byPoint.get(r.pointId())) {
        Part part = part(m.metric(), r);
        if (!r.backfilled()) {
          latest.put(m.id(), new Object[] {part, r});
          live.add(minute(r.collectedAt()));
        }
        if (m.metric() == Metric.SWITCH) continue;
        minutes.computeIfAbsent(minute(r.collectedAt()), k -> new TreeMap<>()).put(key(m.nodeId(), m.metric()), part);
      }
    }
    latest.forEach((id, x) -> {
      Part p = (Part) x[0];
      Reading r = (Reading) x[1];
      nodes.setLatest(id, p.v(), r.text(), p.q(), r.collectedAt());
    });

    List<NodeRow> all = nodes.nodes();
    List<LoadMeasured> loads = new ArrayList<>();
    minutes.forEach((minute, parts) -> {
      rollup.mergeMinute(minute, json.writeValueAsString(parts));
      BigDecimal load = total(minute, all);
      if (load != null && live.contains(minute)) loads.add(new LoadMeasured(minute, load));
    });
    minutes.keySet().stream().map(m -> m.truncatedTo(ChronoUnit.HOURS)).distinct().forEach(hour -> {
      for (NodeRow n : all) {
        if (n.type() == NodeType.TRANSFORMER) {
          rollup.rollTransformer(n.id(), hour, key(n.id(), Metric.APPARENT_KVA), key(n.id(), Metric.OIL_TEMP_C));
        }
      }
    });
    minutes.keySet().stream().map(m -> m.minusMinutes(m.getMinute() % 10)).distinct().forEach(at -> {
      for (NodeRow n : all) if (n.type() == NodeType.METER) rollup.rollQuality(n.id(), at);
    });
    if (!latest.isEmpty()) push.publish("power", "readings", null, null, u -> true);
    return loads;
  }

  private static Part part(Metric metric, Reading r) {
    DataQuality q;
    try {
      q = DataQuality.valueOf(r.quality());
    } catch (IllegalArgumentException | NullPointerException e) {
      q = DataQuality.MISSING;
    }
    BigDecimal v = r.value();
    boolean word = metric == Metric.SWITCH && r.text() != null;
    if (q == DataQuality.MISSING || (v == null && !word) || (v != null && !metric.possible(v))) {
      return new Part(null, DataQuality.MISSING);
    }
    return new Part(v, q);
  }

  /** 园区负荷 = 关口取电 + 光伏 + 储能放电 − 储能充电。少一个数就不算，不拿 0 顶。 */
  private BigDecimal total(OffsetDateTime minute, List<NodeRow> all) {
    JsonNode saved = json.readTree(rollup.parts(minute));
    List<DataQuality> qualities = new ArrayList<>();
    BigDecimal grid = sum(saved, all, NodeType.METER, qualities);
    BigDecimal pv = sum(saved, all, NodeType.PV, qualities);
    BigDecimal storage = sum(saved, all, NodeType.STORAGE, qualities);
    BigDecimal load = grid;
    if (load != null && has(all, NodeType.PV)) load = pv == null ? null : load.add(pv);
    if (load != null && has(all, NodeType.STORAGE)) load = storage == null ? null : load.add(storage);
    rollup.setMinute(minute, load, grid, pv, storage, soc(saved, all),
        load == null ? DataQuality.MISSING : DataQuality.worst(qualities));
    return load;
  }

  private static boolean has(List<NodeRow> all, NodeType type) {
    return all.stream().anyMatch(n -> n.type() == type);
  }

  private static BigDecimal sum(JsonNode saved, List<NodeRow> all, NodeType type, List<DataQuality> qualities) {
    BigDecimal total = null;
    for (NodeRow n : all) {
      if (n.type() != type) continue;
      JsonNode p = saved.path(key(n.id(), Metric.POWER_KW));
      if (!p.path("v").isNumber()) return null;
      qualities.add(DataQuality.valueOf(p.path("q").asString()));
      BigDecimal v = p.path("v").decimalValue();
      total = total == null ? v : total.add(v);
    }
    return total;
  }

  /** 只有一套储能时才有园区的储能电量；几套的电量不能直接平均。 */
  private static BigDecimal soc(JsonNode saved, List<NodeRow> all) {
    List<NodeRow> storages = all.stream().filter(n -> n.type() == NodeType.STORAGE).toList();
    if (storages.size() != 1) return null;
    JsonNode v = saved.path(key(storages.getFirst().id(), Metric.SOC_PCT)).path("v");
    return v.isNumber() ? v.decimalValue() : null;
  }

  static String key(long nodeId, Metric metric) {
    return nodeId + "." + metric;
  }

  private static OffsetDateTime minute(OffsetDateTime t) {
    return t.withOffsetSameInstant(ZoneOffset.UTC).truncatedTo(ChronoUnit.MINUTES);
  }
}
