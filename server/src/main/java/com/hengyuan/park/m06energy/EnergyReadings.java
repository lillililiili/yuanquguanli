package com.hengyuan.park.m06energy;

import com.hengyuan.park.m06energy.EnergyTypes.Scope;
import com.hengyuan.park.m06energy.Tables.SlotRow;
import com.hengyuan.park.m06energy.Tables.UsageMapper;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.IntStream;
import org.springframework.stereotype.Service;

/** 给 M11 查过去几小时每栋楼、每层的负荷和用电。 */
@Service
public class EnergyReadings {
  public static final Duration STEP = Duration.ofMinutes(5);

  private final UsageMapper usage;

  EnergyReadings(UsageMapper usage) {
    this.usage = usage;
  }

  /** 和 times 一样长，没读数的时刻是 null。loadKw 是 5 分钟平均，energyKwh 是当天到那时的用电。 */
  public record Series(List<BigDecimal> loadKw, List<BigDecimal> energyKwh) {}

  /** 键是楼栋 id、楼层 id。没装表的不在里面。 */
  public record Recent(List<OffsetDateTime> times, Map<Long, Series> buildings, Map<Long, Series> floors) {}

  static OffsetDateTime slot(OffsetDateTime t) {
    long step = STEP.toSeconds();
    return OffsetDateTime.ofInstant(Instant.ofEpochSecond(t.toEpochSecond() / step * step), ZoneOffset.UTC);
  }

  /** 到 now 之前最后一个满的 5 分钟为止，共 count 个点。楼栋有楼栋表就用它，没有就把楼层加起来。几块表里缺一块，加起来就是空的。 */
  public Recent recent(OffsetDateTime now, int count) {
    OffsetDateTime end = slot(now);
    OffsetDateTime from = end.minus(STEP.multipliedBy(count));
    List<OffsetDateTime> times = IntStream.range(0, count).mapToObj(i -> from.plus(STEP.multipliedBy(i))).toList();
    Map<Long, Series> meters = new HashMap<>();
    Map<Long, Set<Series>> own = new HashMap<>();
    Map<Long, Set<Series>> byFloor = new HashMap<>();
    Map<Long, Set<Series>> floorsOf = new HashMap<>();
    for (SlotRow r : usage.slots(from, end)) {
      Series s = meters.computeIfAbsent(r.meterId(), k -> empty(count));
      if (r.scope() == Scope.BUILDING) add(own, r.buildingId(), s);
      else {
        add(byFloor, r.floorId(), s);
        add(floorsOf, r.buildingId(), s);
      }
      if (r.slotStart() == null) continue;
      int i = (int) Duration.between(from, r.slotStart()).dividedBy(STEP);
      s.loadKw().set(i, round(r.kw()));
      s.energyKwh().set(i, round(r.dayKwh()));
    }
    floorsOf.forEach(own::putIfAbsent);
    return new Recent(times, sum(own, count), sum(byFloor, count));
  }

  /** 按表来认，不按读数来认：两块表读数一样也是两块。 */
  private static void add(Map<Long, Set<Series>> map, Long id, Series s) {
    if (id != null) map.computeIfAbsent(id, k -> Collections.newSetFromMap(new IdentityHashMap<>())).add(s);
  }

  private static Map<Long, Series> sum(Map<Long, Set<Series>> all, int count) {
    Map<Long, Series> out = new HashMap<>();
    all.forEach((id, meters) -> out.put(id, sum(List.copyOf(meters), count)));
    return out;
  }

  private static Series empty(int count) {
    List<BigDecimal> load = new ArrayList<>();
    List<BigDecimal> energy = new ArrayList<>();
    for (int i = 0; i < count; i++) {
      load.add(null);
      energy.add(null);
    }
    return new Series(load, energy);
  }

  private static Series sum(List<Series> all, int count) {
    Series out = empty(count);
    for (int i = 0; i < count; i++) {
      out.loadKw().set(i, total(all.stream().map(Series::loadKw).toList(), i));
      out.energyKwh().set(i, total(all.stream().map(Series::energyKwh).toList(), i));
    }
    return out;
  }

  private static BigDecimal total(List<List<BigDecimal>> all, int i) {
    BigDecimal total = BigDecimal.ZERO;
    for (List<BigDecimal> one : all) {
      if (one.get(i) == null) return null;
      total = total.add(one.get(i));
    }
    return total;
  }

  private static BigDecimal round(BigDecimal v) {
    return v == null ? null : v.setScale(2, RoundingMode.HALF_UP);
  }
}
