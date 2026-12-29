package com.hengyuan.park.m07power;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m07power.Tables.DayRow;
import com.hengyuan.park.m07power.Tables.RollupMapper;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 给助手和日报：光伏发电、储能充放电。电量按每分钟功率折算，断过数的写明少了多少分钟。 */
@Component
class PowerFacts implements AssistantSource {
  private static final String PATH = "#/power";
  private final RollupMapper rollup;

  PowerFacts(RollupMapper rollup) {
    this.rollup = rollup;
  }

  @Override
  public String need() {
    return Permission.POWER_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    OffsetDateTime from = date.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    OffsetDateTime to = date.plusDays(1).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    DayRow d = rollup.day(from, to);
    if (d == null || d.dataAt() == null) return List.of();
    // 到最后一条数为止一共该有多少分钟
    long minutes = Duration.between(from, d.dataAt()).toMinutes() + 1;
    List<Fact> all = new ArrayList<>();
    if (d.pvMinutes() > 0) {
      Map<String, Object> pv = new LinkedHashMap<>();
      pv.put("发电量 kWh", round(d.pvKwh()));
      pv.put("最高功率 kW", round(d.pvMaxKw()));
      pv.put("缺数的分钟", minutes - d.pvMinutes());
      all.add(new Fact("光伏发电", d.dataAt(), PATH, pv));
    }
    if (d.storageMinutes() > 0) {
      Map<String, Object> s = new LinkedHashMap<>();
      s.put("放电量 kWh", round(d.dischargeKwh()));
      s.put("充电量 kWh", round(d.chargeKwh()));
      s.put("缺数的分钟", minutes - d.storageMinutes());
      all.add(new Fact("储能充放电", d.dataAt(), PATH, s));
    }
    return all;
  }

  private static BigDecimal round(BigDecimal v) {
    return v == null ? null : v.setScale(1, RoundingMode.HALF_UP);
  }
}
