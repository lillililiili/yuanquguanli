package com.hengyuan.park.m06energy;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m06energy.EnergyService.Share;
import com.hengyuan.park.m06energy.EnergyService.Summary;
import com.hengyuan.park.m07power.DataQuality;
import com.hengyuan.park.m07power.LoadMeasured;
import com.hengyuan.park.m07power.PowerReadings;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 给助手和日报：用电量、碳排放、最高负荷。 */
@Component
class EnergyFacts implements AssistantSource {
  private static final String PATH = "#/energy";
  private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");
  private final EnergyService energy;
  private final PowerReadings power;

  EnergyFacts(EnergyService energy, PowerReadings power) {
    this.energy = energy;
    this.power = power;
  }

  @Override
  public String need() {
    return Permission.ENERGY_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    List<Fact> all = new ArrayList<>();
    Summary s = energy.summary(date);
    if (s.energyKwh() != null) {
      Map<String, Object> use = new LinkedHashMap<>();
      use.put("用电量 kWh", round(s.energyKwh(), 1));
      use.put("比前一天同一时刻 %", round(s.changePct(), 1));
      use.put("碳排放 kg", round(s.carbonKg(), 1));
      for (Share c : energy.byCategory(date, date.plusDays(1)).items()) {
        use.put(c.category().text() + "用电 kWh", round(c.energyKwh(), 1));
      }
      if (s.quality() == DataQuality.MISSING) use.put("说明", "有一段没测到");
      all.add(new Fact("用电和碳排放", s.dataAt(), PATH, use));
    }
    LoadMeasured peak = power.peak(EnergyService.start(date), EnergyService.start(date.plusDays(1)));
    if (peak != null) {
      Map<String, Object> load = new LinkedHashMap<>();
      load.put("最高负荷 kW", round(peak.loadKw(), 1));
      load.put("出现时间", peak.minute().atZoneSameInstant(JsonConfig.BEIJING).format(CLOCK));
      load.put("负荷上限 kW", round(s.limitKw(), 1));
      all.add(new Fact("园区负荷", null, PATH, load));
    }
    return all;
  }

  private static BigDecimal round(BigDecimal v, int digits) {
    return v == null ? null : v.setScale(digits, RoundingMode.HALF_UP);
  }
}
