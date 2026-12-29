package com.hengyuan.park.m05work;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m05work.Tables.Order;
import com.hengyuan.park.m05work.Tables.OrderMapper;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 给 AI 助手和日报：某一天的工单件数和平均用时。 */
@Component
class OrderFacts implements AssistantSource {
  private final OrderMapper orders;

  OrderFacts(OrderMapper orders) {
    this.orders = orders;
  }

  @Override
  public String need() {
    return Permission.OPS_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    OffsetDateTime from = date.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    OffsetDateTime to = date.plusDays(1).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    OffsetDateTime now = OffsetDateTime.now();
    long fresh = orders.selectCount(mine(user).ge("created_at", from).lt("created_at", to));
    long open = orders.selectCount(mine(user).lt("created_at", to).and(w -> w.isNull("completed_at").or().ge("completed_at", to))
        .and(w -> w.isNull("closed_at").or().ge("closed_at", to)));
    Map<String, Object> done = orders.selectMaps(mine(user).ge("completed_at", from).lt("completed_at", to)
        .select("count(*) AS total", "round(avg(extract(epoch FROM completed_at - created_at)) / 60, 1) AS minutes")).getFirst();
    long completed = ((Number) done.get("total")).longValue();
    if (fresh + open + completed == 0) return List.of();
    Map<String, Object> data = new LinkedHashMap<>();
    data.put("新增工单 张", fresh);
    data.put("完成工单 张", completed);
    data.put("没做完的工单 张", open);
    data.put("完成工单平均用时 分钟", done.get("minutes"));
    return List.of(new Fact("工单", to.isBefore(now) ? to : now, "#/ops/orders", data));
  }

  private static QueryWrapper<Order> mine(CurrentUser user) {
    Long only = user.ownerFilter();
    return Wrappers.<Order>query().eq(only != null, "assignee_id", only);
  }
}
