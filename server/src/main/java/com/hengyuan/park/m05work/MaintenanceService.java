package com.hengyuan.park.m05work;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.DeviceBrief;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m04event.EventFlow;
import com.hengyuan.park.m04event.Notifier;
import com.hengyuan.park.m05work.Enums.Type;
import com.hengyuan.park.m05work.MaintenanceController.PlanView;
import com.hengyuan.park.m05work.MaintenanceController.SaveRequest;
import com.hengyuan.park.m05work.Tables.Order;
import com.hengyuan.park.m05work.Tables.Plan;
import com.hengyuan.park.m05work.Tables.MaintenancePlanMapper;
import java.time.LocalDate;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class MaintenanceService {
  private static final Logger log = LoggerFactory.getLogger(MaintenanceService.class);
  private static final Map<String, String> SORTABLE = Map.of("nextDueOn", "next_due_on", "name", "name");
  private final MaintenancePlanMapper mapper;
  private final OrderBook book;
  private final EventFlow events;
  private final AssetDirectory assets;
  private final UserDirectory users;
  private final Notifier notifier;
  private final TransactionTemplate tx;

  MaintenanceService(MaintenancePlanMapper mapper, OrderBook book, EventFlow events, AssetDirectory assets, UserDirectory users,
      Notifier notifier, TransactionTemplate tx) {
    this.mapper = mapper;
    this.book = book;
    this.events = events;
    this.assets = assets;
    this.users = users;
    this.notifier = notifier;
    this.tx = tx;
  }

  PageResult<PlanView> list(String keyword, PageQuery q) {
    String word = keyword == null ? "" : keyword.strip();
    Page<Plan> page = q.toPage(SORTABLE, "nextDueOn");
    mapper.selectPage(page, Wrappers.<Plan>query()
        .apply(!word.isEmpty(), "position(lower({0}) in lower(concat_ws(' ', name, content))) > 0", word));
    return PageResult.of(page, this::view);
  }

  private PlanView view(Plan p) {
    return view(p, null);
  }

  private PlanView view(Plan p, String orderNo) {
    DeviceBrief d = assets.device(p.deviceId);
    UserBrief u = p.defaultAssigneeId == null ? null : users.find(p.defaultAssigneeId);
    return new PlanView(p.id, p.name, p.deviceId, d == null ? null : d.name(), d == null ? null : d.assetNo(), p.content,
        p.cycleDays, p.nextDueOn, p.defaultAssigneeId, u == null ? null : u.realName(), p.enabled, orderNo);
  }

  @Transactional
  PlanView save(Long id, SaveRequest q) {
    Plan p = id == null ? new Plan() : mapper.lock(id);
    if (p == null) throw BizException.notFound();
    if (assets.device(q.deviceId()) == null) throw BizException.field("deviceId", "没有这台设备");
    try {
      events.handler(q.defaultAssigneeId());
    } catch (BizException e) {
      throw BizException.field("defaultAssigneeId", e.getMessage());
    }
    p.name = q.name().strip();
    p.deviceId = q.deviceId();
    p.content = q.content().strip();
    p.cycleDays = q.cycleDays();
    p.nextDueOn = q.nextDueOn();
    p.defaultAssigneeId = q.defaultAssigneeId();
    p.enabled = q.enabled();
    LogTarget.set("保养计划", p.name, null);
    try {
      if (id == null) mapper.insert(p);
      else mapper.updateById(p);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "name", "这台设备已有同名计划");
    }
    return view(p, generate(p)); // 今天到期的不等整点
  }

  @Transactional
  void delete(long id) {
    Plan p = mapper.lock(id);
    if (p == null) throw BizException.notFound();
    LogTarget.set("保养计划", p.name, null);
    mapper.deleteById(id);
  }

  /** 每小时看一次有没有到期的。一个计划出错不影响别的。 */
  @Scheduled(cron = "0 5 * * * *")
  void generateDue() {
    for (Long id : mapper.due(LocalDate.now(JsonConfig.BEIJING))) {
      try {
        tx.executeWithoutResult(s -> {
          Plan p = mapper.lock(id);
          if (p != null) generate(p);
        });
      } catch (RuntimeException e) {
        log.error("保养计划 {} 没生成工单", id, e);
      }
    }
  }

  /** 停机漏掉几期的，只补一张，下次日期顺延到今天以后。计划这一行已经锁住。返回派出的工单号，没派返回 null。 */
  private String generate(Plan p) {
    LocalDate today = LocalDate.now(JsonConfig.BEIJING);
    if (!p.enabled || p.nextDueOn.isAfter(today)) return null;
    if (events.handlers().stream().noneMatch(u -> u.id().equals(p.defaultAssigneeId))) {
      notifier.send("maintenance_plan", p.id, users.withPermission(Permission.EVENT_DISPATCH).stream().map(UserBrief::id).toList(),
          "保养计划要换负责人：" + p.name + "（" + p.nextDueOn + "）", "原负责人已停用或不能接单，换人后才会生成工单。");
      return null;
    }
    Order o = new Order();
    o.type = Type.PLANNED;
    o.title = p.name;
    o.content = p.content;
    o.planId = p.id;
    o.planDueOn = p.nextDueOn;
    o.assigneeId = p.defaultAssigneeId;
    o.idempotencyKey = "plan-" + p.id + "-" + p.nextDueOn;
    book.at(o, assets.device(p.deviceId));
    // 把日期改回已经生成过的那一期，不再生成第二张
    if (!book.exists(o.idempotencyKey)) book.insert(o, p.content);
    while (!p.nextDueOn.isAfter(today)) p.nextDueOn = p.nextDueOn.plusDays(p.cycleDays);
    mapper.updateById(p);
    return o.orderNo;
  }
}
