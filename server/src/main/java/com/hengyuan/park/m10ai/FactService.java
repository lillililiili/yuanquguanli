package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.contract.AssistantSource.Fact;
import com.hengyuan.park.common.json.JsonConfig;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/** 从各模块取数，只取提问人有权限看的。 */
@Service
class FactService {
  private static final Logger log = LoggerFactory.getLogger(FactService.class);
  private static final Pattern DAY = Pattern.compile("(?:(\\d{4})[-年/])?(\\d{1,2})[-月/](\\d{1,2})日?");
  /** 日报和回答里各块的次序：先是要处理的，再是用能，最后是现状。不在表里的排最后。 */
  private static final List<String> ORDER = List.of("#/events", "#/ops/orders", "#/power", "#/energy", "#/ops/devices", "#/security", "#/access");
  private final ObjectProvider<AssistantSource> sources;

  FactService(ObjectProvider<AssistantSource> sources) {
    this.sources = sources;
  }

  record Item(LocalDate date, String need, Fact fact) {}

  /** failed 为真表示有模块没取到，回答和日报里要说明。 */
  record Facts(List<Item> items, boolean failed) {}

  Facts collect(Set<LocalDate> dates, CurrentUser user) {
    List<Item> items = new ArrayList<>();
    boolean failed = false;
    for (LocalDate date : dates) {
      List<Item> day = new ArrayList<>();
      for (AssistantSource s : sources.orderedStream().toList()) {
        if (!user.can(s.need())) continue;
        try {
          s.facts(date, user).forEach(f -> day.add(new Item(date, s.need(), f)));
        } catch (RuntimeException e) {
          failed = true;
          log.warn("取数出错：{}", s.getClass().getSimpleName(), e);
        }
      }
      day.sort(Comparator.comparingInt(i -> rank(i.fact().path())));
      items.addAll(day);
    }
    return new Facts(items, failed);
  }

  private static int rank(String path) {
    for (int i = 0; i < ORDER.size(); i++) {
      if (path.startsWith(ORDER.get(i))) return i;
    }
    return ORDER.size();
  }

  static LocalDate today() {
    return LocalDate.now(JsonConfig.BEIJING);
  }

  /** 问题里提到了哪几天。今天总是算上，最多 3 天，将来的不算。 */
  static Set<LocalDate> datesIn(String question, LocalDate today) {
    Set<LocalDate> out = new LinkedHashSet<>();
    out.add(today);
    if (question.contains("昨")) out.add(today.minusDays(1));
    if (question.contains("前天")) out.add(today.minusDays(2));
    Matcher m = DAY.matcher(question);
    while (m.find() && out.size() < 3) {
      try {
        int month = Integer.parseInt(m.group(2));
        int day = Integer.parseInt(m.group(3));
        LocalDate d = LocalDate.of(m.group(1) == null ? today.getYear() : Integer.parseInt(m.group(1)), month, day);
        if (m.group(1) == null && d.isAfter(today)) d = d.minusYears(1); // 一月问“12月30日”，指去年的
        if (!d.isAfter(today)) out.add(d);
      } catch (DateTimeException e) {
        // 不是日期，例 13-45
      }
    }
    return out;
  }
}
