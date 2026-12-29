package com.hengyuan.park.m07power;

import com.hengyuan.park.m07power.Tables.RollupMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.stereotype.Service;

/** 给 M06 查园区负荷用。负荷只由 M07 算。 */
@Service
public class PowerReadings {
  public record LoadPoint(OffsetDateTime time, BigDecimal loadKw, DataQuality quality) {}

  private final PowerService power;
  private final RollupMapper rollup;

  PowerReadings(PowerService power, RollupMapper rollup) {
    this.power = power;
    this.rollup = rollup;
  }

  public record DayPeak(LocalDate date, BigDecimal maxKw, OffsetDateTime maxAt) {}

  /** 每 5 分钟一点，取平均。没收到数的点是空的。 */
  public List<LoadPoint> loadCurve(LocalDate date) {
    return power.curve(date).items().stream().map(i -> new LoadPoint(i.time(), i.loadKw(), i.quality())).toList();
  }

  /** 时段内最高的一分钟，没有数返回 null。 */
  public BigDecimal maxLoad(OffsetDateTime from, OffsetDateTime to) {
    return rollup.maxLoad(from, to);
  }

  /** 从 from 到 to 前一天，每天负荷最高的那一分钟。没有数的日子 maxKw 为 null。 */
  public List<DayPeak> dailyPeaks(LocalDate from, LocalDate to) {
    return rollup.dailyPeaks(from, to);
  }

  /** 时段内负荷最高的那一分钟，没有数返回 null。 */
  public LoadMeasured peak(OffsetDateTime from, OffsetDateTime to) {
    return rollup.peak(from, to);
  }
}
