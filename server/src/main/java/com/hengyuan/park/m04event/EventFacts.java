package com.hengyuan.park.m04event;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m04event.Enums.Level;
import com.hengyuan.park.m04event.Tables.Event;
import com.hengyuan.park.m04event.Tables.EventMapper;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 给 AI 助手和日报：某一天的事件件数，加还没归档的几件。 */
@Component
class EventFacts implements AssistantSource {
  private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("MM-dd HH:mm");
  private final EventMapper events;

  EventFacts(EventMapper events) {
    this.events = events;
  }

  @Override
  public String need() {
    return Permission.EVENT_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    OffsetDateTime from = date.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    OffsetDateTime to = date.plusDays(1).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    OffsetDateTime now = OffsetDateTime.now();
    OffsetDateTime dataAt = to.isBefore(now) ? to : now;
    Map<String, Object> data = new LinkedHashMap<>();
    long fresh = events.selectCount(mine(user).ge("occurred_at", from).lt("occurred_at", to));
    long open = events.selectCount(open(user, to));
    long archived = events.selectCount(mine(user).ge("archived_at", from).lt("archived_at", to));
    if (fresh + open + archived == 0) return List.of();
    data.put("新增事件 件", fresh);
    data.put("没归档的事件 件", open);
    data.put("当天归档 件", archived);
    for (Level l : Level.values()) {
      data.put("新增" + l.text() + "事件 件", events.selectCount(mine(user).ge("occurred_at", from).lt("occurred_at", to).eq("level", l)));
      data.put("没归档的" + l.text() + "事件 件", events.selectCount(open(user, to).eq("level", l)));
    }
    List<Fact> facts = new ArrayList<>(List.of(new Fact("事件", dataAt, "#/events/pending", data)));
    if (open > 0) {
      boolean today = to.isAfter(now);
      Map<String, Object> latest = new LinkedHashMap<>();
      for (Event e : events.selectList(open(user, to).orderByDesc("occurred_at", "id").last("LIMIT 5"))) {
        latest.put(e.eventNo + " " + e.title, e.level.text() + "，" + (today ? e.status.text() + "，" : "") + (e.place().isEmpty() ? "" : e.place() + "，")
            + e.occurredAt.atZoneSameInstant(JsonConfig.BEIJING).format(TIME) + " 发现");
      }
      facts.add(new Fact("最近没归档的事件", dataAt, "#/events/pending", latest));
    }
    return facts;
  }

  private static QueryWrapper<Event> mine(CurrentUser user) {
    Long only = user.ownerFilter();
    return Wrappers.<Event>query().eq(only != null, "assignee_id", only);
  }

  /** 到那一刻还没归档的。看以前的日子时，后来才归档的也算。 */
  private static QueryWrapper<Event> open(CurrentUser user, OffsetDateTime at) {
    return mine(user).lt("occurred_at", at).and(w -> w.isNull("archived_at").or().ge("archived_at", at));
  }
}
