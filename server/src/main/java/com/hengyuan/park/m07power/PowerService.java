package com.hengyuan.park.m07power;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m07power.PowerTypes.Metric;
import com.hengyuan.park.m07power.PowerTypes.NodeType;
import com.hengyuan.park.m07power.PowerTypes.StorageMode;
import com.hengyuan.park.m07power.PowerTypes.SwitchState;
import com.hengyuan.park.m07power.Tables.HourRow;
import com.hengyuan.park.m07power.Tables.LinkRow;
import com.hengyuan.park.m07power.Tables.MapRow;
import com.hengyuan.park.m07power.Tables.MinuteRow;
import com.hengyuan.park.m07power.Tables.NodeMapper;
import com.hengyuan.park.m07power.Tables.NodeRow;
import com.hengyuan.park.m07power.Tables.QualityRow;
import com.hengyuan.park.m07power.Tables.RollupMapper;
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

/** 供配电的查询。实时值超过 5 分钟没更新就不显示，免得把旧数当现在的。 */
@Service
class PowerService {
  static final Duration FRESH = Duration.ofMinutes(5);
  private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
  private static final Duration MAX_RANGE = Duration.ofDays(31);

  private final NodeMapper nodes;
  private final RollupMapper rollup;

  PowerService(NodeMapper nodes, RollupMapper rollup) {
    this.nodes = nodes;
    this.rollup = rollup;
  }

  record NodeView(Long id, String code, String name, NodeType type, String voltageLevel, BigDecimal ratedCapacityKva,
      BigDecimal posX, BigDecimal posY, Long deviceId) {}

  record Topology(List<NodeView> nodes, List<LinkRow> links) {}

  /** missingReason：没有数时说明为什么，有数时是 null。alarmMetrics：按报警规则正在超限的量。 */
  record Realtime(Long nodeId, SwitchState switchState, BigDecimal voltageKv, BigDecimal currentA, BigDecimal powerKw,
      BigDecimal apparentKva, BigDecimal loadRatePct, BigDecimal oilTempC, BigDecimal socPct, OffsetDateTime collectedAt,
      DataQuality quality, String missingReason, List<Metric> alarmMetrics) {}

  record Items<T>(List<T> items) {}

  record Summary(BigDecimal loadKw, BigDecimal gridKw, BigDecimal powerFactor, BigDecimal pvKw, BigDecimal pvTodayKwh,
      BigDecimal storageKw, StorageMode storageMode, BigDecimal socPct, BigDecimal storageAvailableKwh,
      OffsetDateTime dataAt, DataQuality quality) {}

  record Curve(LocalDate date, List<MinuteRow> items) {}

  record Hours(BigDecimal capacityKva, List<HourRow> items) {}

  record Quality(QualityRow latest, List<QualityRow> items) {}

  Topology topology() {
    return new Topology(nodes.nodes().stream().map(n -> new NodeView(n.id(), n.code(), n.name(), n.type(),
        n.voltageLevel(), n.ratedCapacityKva(), n.posX(), n.posY(), n.deviceId())).toList(), nodes.links());
  }

  Items<Realtime> realtime() {
    OffsetDateTime since = OffsetDateTime.now().minus(FRESH);
    Map<Long, List<MapRow>> maps = nodes.maps().stream().collect(Collectors.groupingBy(MapRow::nodeId));
    List<Long> alarms = nodes.alarmPoints();
    return new Items<>(nodes.nodes().stream().filter(n -> n.type() != NodeType.BUS)
        .map(n -> realtime(n, maps.getOrDefault(n.id(), List.of()), since, alarms)).toList());
  }

  private static Realtime realtime(NodeRow n, List<MapRow> maps, OffsetDateTime since, List<Long> alarms) {
    Map<Metric, BigDecimal> v = new EnumMap<>(Metric.class);
    List<DataQuality> qualities = new ArrayList<>();
    SwitchState state = n.type() == NodeType.BREAKER ? SwitchState.UNKNOWN : null;
    boolean stale = false;
    for (MapRow m : maps) {
      if (m.metric() == Metric.TODAY_KWH) continue;
      boolean fresh = fresh(m, since);
      stale |= !fresh;
      qualities.add(fresh ? m.lastQuality() : DataQuality.MISSING);
      if (!fresh) continue;
      if (m.metric() == Metric.SWITCH) {
        if (m.lastQuality() != DataQuality.MISSING) state = SwitchState.of(m.lastValue(), m.lastText());
      } else if (m.lastValue() != null) {
        v.put(m.metric(), m.lastValue());
      }
    }
    DataQuality q = DataQuality.worst(qualities);
    String why = q != DataQuality.MISSING ? null : maps.isEmpty() ? "还没接测点"
        : stale ? "超过 5 分钟没有新读数" : "设备报了缺测";
    BigDecimal kva = v.get(Metric.APPARENT_KVA);
    BigDecimal rate = kva == null || n.ratedCapacityKva() == null || n.ratedCapacityKva().signum() == 0 ? null
        : kva.multiply(HUNDRED).divide(n.ratedCapacityKva(), 2, RoundingMode.HALF_UP);
    return new Realtime(n.id(), state, v.get(Metric.VOLTAGE_KV), v.get(Metric.CURRENT_A), v.get(Metric.POWER_KW), kva,
        rate, v.get(Metric.OIL_TEMP_C), v.get(Metric.SOC_PCT),
        maps.stream().map(MapRow::lastCollectedAt).filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null),
        q, why, maps.stream().filter(m -> alarms.contains(m.pointId())).map(MapRow::metric).toList());
  }

  private static boolean fresh(MapRow m, OffsetDateTime since) {
    return m.lastCollectedAt() != null && !m.lastCollectedAt().isBefore(since);
  }

  Summary summary() {
    OffsetDateTime since = OffsetDateTime.now().minus(FRESH);
    List<NodeRow> all = nodes.nodes();
    List<MapRow> maps = nodes.maps();
    Total grid = total(all, maps, NodeType.METER, Metric.POWER_KW, since);
    Total pv = total(all, maps, NodeType.PV, Metric.POWER_KW, since);
    Total storage = total(all, maps, NodeType.STORAGE, Metric.POWER_KW, since);
    BigDecimal load = grid.value();
    if (load != null && pv.count() > 0) load = pv.value() == null ? null : load.add(pv.value());
    if (load != null && storage.count() > 0) load = storage.value() == null ? null : load.add(storage.value());
    OffsetDateTime today = LocalDate.now(JsonConfig.BEIJING).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    List<DataQuality> used = new ArrayList<>(grid.qualities());
    used.addAll(pv.qualities());
    used.addAll(storage.qualities());
    return new Summary(load, grid.value(), powerFactor(all, maps, since), pv.value(),
        // 晚上逆变器停了，今天最后报的发电量仍然算数
        total(all, maps, NodeType.PV, Metric.TODAY_KWH, today).value(),
        storage.value(), StorageMode.of(storage.value()),
        storage.count() == 1 ? total(all, maps, NodeType.STORAGE, Metric.SOC_PCT, since).value() : null,
        total(all, maps, NodeType.STORAGE, Metric.AVAILABLE_KWH, since).value(),
        maps.stream().filter(m -> m.metric() == Metric.POWER_KW && m.type() != NodeType.LOAD)
            .map(MapRow::lastCollectedAt).filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null),
        load == null ? DataQuality.MISSING : DataQuality.worst(used));
  }

  /** value 为 null 表示有元件没数，加不出来。count 是接线图上这种元件有几个。 */
  private record Total(BigDecimal value, int count, List<DataQuality> qualities) {}

  private static Total total(List<NodeRow> all, List<MapRow> maps, NodeType type, Metric metric, OffsetDateTime since) {
    BigDecimal sum = BigDecimal.ZERO;
    boolean whole = true;
    int count = 0;
    List<DataQuality> qualities = new ArrayList<>();
    for (NodeRow n : all) {
      if (n.type() != type) continue;
      count++;
      MapRow m = find(maps, n.id(), metric, since);
      if (m == null) whole = false;
      else {
        sum = sum.add(m.lastValue());
        qualities.add(m.lastQuality());
      }
    }
    return new Total(whole && count > 0 ? sum : null, count, qualities);
  }

  private static MapRow find(List<MapRow> maps, long nodeId, Metric metric, OffsetDateTime since) {
    return maps.stream().filter(m -> m.nodeId() == nodeId && m.metric() == metric && m.lastValue() != null
        && fresh(m, since)).findFirst().orElse(null);
  }

  /** 几个关口合起来的功率因数 = 总有功 ÷ 总视在。 */
  private static BigDecimal powerFactor(List<NodeRow> all, List<MapRow> maps, OffsetDateTime since) {
    BigDecimal kw = BigDecimal.ZERO;
    BigDecimal kva = BigDecimal.ZERO;
    for (NodeRow n : all) {
      if (n.type() != NodeType.METER) continue;
      MapRow p = find(maps, n.id(), Metric.POWER_KW, since);
      MapRow f = find(maps, n.id(), Metric.POWER_FACTOR, since);
      if (p == null || f == null || f.lastValue().signum() == 0) return null;
      kw = kw.add(p.lastValue());
      kva = kva.add(p.lastValue().divide(f.lastValue(), MathContext.DECIMAL64).abs());
    }
    return kva.signum() == 0 ? null : kw.divide(kva, 4, RoundingMode.HALF_UP);
  }

  Curve curve(LocalDate date) {
    LocalDate d = date == null ? LocalDate.now(JsonConfig.BEIJING) : date;
    OffsetDateTime from = d.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    OffsetDateTime end = from.plusDays(1);
    OffsetDateTime now = OffsetDateTime.now();
    if (now.isBefore(end)) end = now;
    return new Curve(d, end.isAfter(from) ? rollup.curve(from, end) : List.of());
  }

  Hours transformerHours(long nodeId, OffsetDateTime startAt, OffsetDateTime endAt) {
    NodeRow n = node(nodeId, NodeType.TRANSFORMER);
    Range r = range(startAt, endAt);
    return new Hours(n.ratedCapacityKva(), rollup.hours(nodeId, r.from(), r.to()));
  }

  Quality quality(Long nodeId, OffsetDateTime startAt, OffsetDateTime endAt) {
    if (nodeId == null) throw BizException.field("nodeId", "请选择计量点");
    node(nodeId, NodeType.METER);
    Range r = range(startAt, endAt);
    List<QualityRow> items = rollup.quality(nodeId, r.from(), r.to());
    return new Quality(items.isEmpty() ? null : items.getLast(), items);
  }

  NodeRow node(long id, NodeType type) {
    return nodes.nodes().stream().filter(n -> n.id() == id && n.type() == type).findFirst()
        .orElseThrow(BizException::notFound);
  }

  private record Range(OffsetDateTime from, OffsetDateTime to) {}

  /** 不填就是最近 24 小时，最多查 31 天。 */
  private static Range range(OffsetDateTime startAt, OffsetDateTime endAt) {
    OffsetDateTime to = endAt == null ? OffsetDateTime.now() : endAt;
    OffsetDateTime from = startAt == null ? to.minusDays(1) : startAt;
    if (!from.isBefore(to)) throw BizException.field("endAt", "结束时间要晚于开始时间");
    if (Duration.between(from, to).compareTo(MAX_RANGE) > 0) throw BizException.field("startAt", "一次最多查 31 天");
    return new Range(from, to);
  }
}
