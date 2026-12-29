package com.hengyuan.park.m06energy;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m06energy.EnergyTypes.Category;
import com.hengyuan.park.m06energy.Tables.BuildingRow;
import com.hengyuan.park.m06energy.Tables.CarbonRow;
import com.hengyuan.park.m06energy.Tables.CarbonTarget;
import com.hengyuan.park.m06energy.Tables.CategoryRow;
import com.hengyuan.park.m06energy.Tables.Covered;
import com.hengyuan.park.m06energy.Tables.FloorRow;
import com.hengyuan.park.m06energy.Tables.FlowRow;
import com.hengyuan.park.m06energy.Tables.ForecastMapper;
import com.hengyuan.park.m06energy.Tables.ForecastRow;
import com.hengyuan.park.m06energy.Tables.HourRow;
import com.hengyuan.park.m06energy.Tables.LimitMapper;
import com.hengyuan.park.m06energy.Tables.ParkDay;
import com.hengyuan.park.m06energy.Tables.TargetMapper;
import com.hengyuan.park.m06energy.Tables.UsageMapper;
import com.hengyuan.park.m07power.DataQuality;
import com.hengyuan.park.m07power.PowerReadings;
import com.hengyuan.park.m07power.PowerReadings.DayPeak;
import com.hengyuan.park.m07power.PowerReadings.LoadPoint;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import org.springframework.stereotype.Service;

/** 用电、负荷、碳排放的查询。电量来自电表累计值，负荷来自 M07。 */
@Service
class EnergyService {
  private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
  private static final int MAX_DAYS = 366;

  private final UsageMapper usage;
  private final LimitMapper limits;
  private final ForecastMapper forecasts;
  private final TargetMapper targets;
  private final PowerReadings power;

  EnergyService(UsageMapper usage, LimitMapper limits, ForecastMapper forecasts, TargetMapper targets, PowerReadings power) {
    this.usage = usage;
    this.limits = limits;
    this.forecasts = forecasts;
    this.targets = targets;
    this.power = power;
  }

  record Items<T>(List<T> items) {}

  /** changePct 是和昨天同一时刻比；今天或昨天有一段没测到就不比。 */
  record Summary(LocalDate date, BigDecimal energyKwh, BigDecimal yesterdaySameTimeKwh, BigDecimal changePct,
      BigDecimal carbonKg, BigDecimal carbonFactor, BigDecimal limitKw, BigDecimal balanceDiffKwh, OffsetDateTime dataAt,
      DataQuality quality) {}

  record ForecastPoint(OffsetDateTime time, BigDecimal forecastKw) {}

  record Forecast(OffsetDateTime generatedAt, String modelName, List<ForecastPoint> items) {}

  record LoadCurve(BigDecimal limitKw, List<LoadPoint> items, Forecast forecast) {}

  record Share(Category category, BigDecimal energyKwh, BigDecimal sharePct) {}

  record ByCategory(List<Share> items, BigDecimal totalKwh) {}

  record Flow(BigDecimal totalKwh, List<BuildingRow> buildings, List<FlowRow> items) {}

  record Carbon(List<CarbonRow> items, BigDecimal targetT, BigDecimal usedT) {}

  static LocalDate today() {
    return LocalDate.now(JsonConfig.BEIJING);
  }

  static LocalDate orToday(LocalDate d) {
    return d == null ? today() : d;
  }

  static OffsetDateTime start(LocalDate d) {
    return d.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
  }

  Summary summary(LocalDate date) {
    LocalDate d = orToday(date);
    OffsetDateTime from = start(d);
    ParkDay day = usage.parkDay(d);
    OffsetDateTime dataAt = usage.parkDataAt(from, from.plusDays(1));
    BigDecimal before = null;
    if (dataAt != null) {
      // 和昨天比到今天最后一条读数的时刻
      Covered y = usage.parkUntil(from.minusDays(1), dataAt.minusDays(1));
      int hours = (int) Math.ceilDiv(Duration.between(from, dataAt).toSeconds(), 3600);
      if (hours > 0 && y.hours() == hours) before = y.energyKwh();
    }
    BigDecimal kwh = day.energyKwh();
    BigDecimal change = kwh == null || before == null || before.signum() == 0 || !day.whole() ? null
        : kwh.subtract(before).multiply(HUNDRED).divide(before, 2, RoundingMode.HALF_UP);
    BigDecimal parts = byCategory(d, d.plusDays(1)).totalKwh();
    OffsetDateTime end = from.plusDays(1);
    OffsetDateTime at = OffsetDateTime.now().isBefore(end) ? OffsetDateTime.now() : end.minusSeconds(1);
    return new Summary(d, kwh, before, change, day.carbonKg(), day.carbonFactor(), limits.at(at),
        kwh == null || parts == null ? null : kwh.subtract(parts), dataAt, day.whole() ? DataQuality.GOOD : DataQuality.MISSING);
  }

  LoadCurve loadCurve(LocalDate date) {
    LocalDate d = orToday(date);
    OffsetDateTime end = start(d.plusDays(1));
    OffsetDateTime at = OffsetDateTime.now().isBefore(end) ? OffsetDateTime.now() : end.minusSeconds(1);
    List<ForecastRow> f = forecasts.latest(start(d), end);
    return new LoadCurve(limits.at(at), power.loadCurve(d), f.isEmpty() ? null
        : new Forecast(f.getFirst().generatedAt(), f.getFirst().modelName(),
            f.stream().map(r -> new ForecastPoint(r.time(), r.forecastKw())).toList()));
  }

  Items<DayPeak> loadDaily(LocalDate startDate, LocalDate endDate) {
    Range r = range(startDate, endDate, 7);
    return new Items<>(power.dailyPeaks(r.from(), r.to()));
  }

  /** 四项都列出来，没数的是空的。占比按有数的几项算。 */
  ByCategory byCategory(LocalDate startDate, LocalDate endDate) {
    Range r = range(startDate, endDate, 1);
    List<CategoryRow> rows = usage.byCategory(r.from(), r.to());
    BigDecimal total = rows.stream().map(CategoryRow::energyKwh).filter(Objects::nonNull).reduce(BigDecimal::add).orElse(null);
    return new ByCategory(List.of(Category.values()).stream().map(c -> {
      BigDecimal v = rows.stream().filter(x -> x.category() == c).map(CategoryRow::energyKwh).filter(Objects::nonNull)
          .findFirst().orElse(null);
      return new Share(c, v, v == null || total.signum() == 0 ? null
          : v.multiply(HUNDRED).divide(total, 2, RoundingMode.HALF_UP));
    }).toList(), total);
  }

  Items<HourRow> hourly(LocalDate date, Category category) {
    OffsetDateTime from = start(orToday(date));
    return new Items<>(usage.hours(from, from.plusDays(1), category));
  }

  Items<BuildingRow> byBuilding(LocalDate date) {
    return new Items<>(usage.byBuilding(orToday(date)));
  }

  Items<FloorRow> byFloor(Long buildingId, LocalDate date) {
    if (buildingId == null) throw BizException.field("buildingId", "请选择楼栋");
    return new Items<>(usage.byFloor(buildingId, orToday(date)));
  }

  Flow flow(LocalDate date) {
    LocalDate d = orToday(date);
    return new Flow(usage.parkDay(d).energyKwh(), usage.byBuilding(d), usage.flow(d));
  }

  /** 目标和已用都是结束那天所在的月。 */
  Carbon carbonDaily(LocalDate startDate, LocalDate endDate) {
    Range r = range(startDate, endDate, 7);
    LocalDate last = r.to().minusDays(1);
    LocalDate month = last.withDayOfMonth(1);
    CarbonTarget target = targets.selectOne(Wrappers.<CarbonTarget>query().eq("period", month.toString().substring(0, 7)));
    BigDecimal used = usage.carbon(month, r.to()).stream().map(CarbonRow::carbonKg).filter(Objects::nonNull)
        .reduce(BigDecimal::add).orElse(null);
    return new Carbon(usage.carbon(r.from(), r.to()), target == null ? null : target.targetT,
        used == null ? null : used.movePointLeft(3));
  }

  private record Range(LocalDate from, LocalDate to) {}

  /** 都不填就是到今天为止的 days 天。不含结束那天。 */
  private static Range range(LocalDate startDate, LocalDate endDate, int days) {
    LocalDate to = endDate == null ? today().plusDays(1) : endDate;
    LocalDate from = startDate == null ? to.minusDays(days) : startDate;
    if (!from.isBefore(to)) throw BizException.field("endDate", "结束日期要晚于开始日期");
    if (from.plusDays(MAX_DAYS).isBefore(to)) throw BizException.field("startDate", "一次最多查一年");
    return new Range(from, to);
  }
}
