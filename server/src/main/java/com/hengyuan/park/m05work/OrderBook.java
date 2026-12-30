package com.hengyuan.park.m05work;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.contract.AssetDirectory.DeviceBrief;
import com.hengyuan.park.common.contract.AssetDirectory.Place;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m04event.EventOrders;
import com.hengyuan.park.m04event.Notifier;
import com.hengyuan.park.m05work.Enums.*;
import com.hengyuan.park.m05work.Tables.*;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 工单表只在这里和 WorkOrderService 写。这里放新建、完成、关闭，事件模块也从这里进来。 */
@Component
class OrderBook implements EventOrders {
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyyMMdd");
  private final OrderMapper orders;
  private final LogMapper logs;
  private final UserDirectory users;
  private final DeviceControl devices;
  private final Notifier notifier;

  OrderBook(OrderMapper orders, LogMapper logs, UserDirectory users, DeviceControl devices, Notifier notifier) {
    this.orders = orders;
    this.logs = logs;
    this.users = users;
    this.devices = devices;
    this.notifier = notifier;
  }

  /** 记下设备和它现在的位置，以后设备搬走也不变。 */
  void at(Order o, DeviceBrief d) {
    o.deviceId = d.id();
    o.deviceNameSnapshot = d.name();
    o.assetNoSnapshot = d.assetNo();
    at(o, d.place());
  }

  void at(Order o, Place p) {
    o.buildingId = p.buildingId();
    String where = Stream.of(p.buildingName(), p.floorName(), p.roomName()).filter(Objects::nonNull).collect(Collectors.joining(" "));
    o.locationSnapshot = where.isEmpty() ? null : where;
  }

  /** 补上编号、负责人、状态，存进去，通知负责人。在事务里调。 */
  Order insert(Order o, String note) {
    UserBrief u = users.find(o.assigneeId);
    CurrentUser me = Auth.userOrNull();
    orders.queue();
    String prefix = "WO-" + LocalDate.now(JsonConfig.BEIJING).format(DAY) + "-";
    o.orderNo = prefix + String.format("%03d", orders.lastNo(prefix) + 1);
    o.status = Status.PENDING_ACCEPT;
    o.version = 0;
    o.assigneeNameSnapshot = u.realName();
    o.assigneeDeptSnapshot = u.departmentName();
    o.dispatchedBy = me == null ? null : me.id();
    orders.insert(o);
    log(o, "派单", note, OffsetDateTime.now(), null);
    tellAssignee(o, "新工单：" + o.title);
    return o;
  }

  private void tellAssignee(Order o, String title) {
    notifier.send("work_order", o.id, List.of(o.assigneeId), title,
        o.orderNo + (o.locationSnapshot == null ? "" : "，" + o.locationSnapshot) + "，请接单处理。");
  }

  /** 原负责人也要知道，免得白跑一趟。 */
  void tellReassigned(Order o, long before, String reason) {
    tellAssignee(o, "改派给你：" + o.title + stamp());
    notifier.send("work_order", o.id, List.of(before), "已改派，不用处理了：" + o.title + stamp(),
        o.orderNo + " 改由" + o.assigneeNameSnapshot + "处理。" + reason);
  }

  /** 改派、退回可能不止一次，标题带上时间才不会被当成重复通知。 */
  private static String stamp() {
    return "（" + OffsetDateTime.now(JsonConfig.BEIJING).format(DateTimeFormatter.ofPattern("MM-dd HH:mm:ss")) + "）";
  }

  boolean exists(String idempotencyKey) {
    return orders.selectCount(Wrappers.<Order>query().eq("idempotency_key", idempotencyKey)) > 0;
  }

  void save(Order o) {
    if (orders.updateById(o) == 0) throw new BizException(ErrorCode.VERSION_CONFLICT);
  }

  void log(Order o, String action, String content, OffsetDateTime at, String key) {
    CurrentUser u = Auth.userOrNull();
    OrderLog l = new OrderLog();
    l.workOrderId = o.id;
    l.action = action;
    l.content = content;
    l.operatorId = u == null ? null : u.id();
    l.operatorNameSnapshot = u == null ? "系统" : u.realName();
    l.happenedAt = at;
    l.idempotencyKey = key;
    logs.insert(l);
  }

  void complete(Order o, OffsetDateTime at) {
    o.status = Status.COMPLETED;
    o.completedAt = at;
    save(o);
    if (o.deviceId != null) devices.changeOpenRepairs(o.deviceId, -1);
  }

  void close(Order o, String reason) {
    boolean processing = o.status == Status.PROCESSING;
    o.status = Status.CLOSED;
    o.closeReason = reason;
    o.closedAt = OffsetDateTime.now();
    save(o);
    log(o, "关闭", reason, o.closedAt, null);
    notifier.send("work_order", o.id, List.of(o.assigneeId), "已关闭，不用处理了：" + o.title, o.orderNo + " 已关闭。原因：" + reason);
    if (processing && o.deviceId != null) devices.changeOpenRepairs(o.deviceId, -1);
  }

  // ———— 事件模块调 ————

  @Override
  @Transactional
  public Brief create(NewOrder n) {
    Order o = new Order();
    o.type = Type.EVENT;
    o.title = n.title();
    o.content = n.content();
    o.eventId = n.eventId();
    o.eventNoSnapshot = n.eventNo();
    o.deviceId = n.deviceId();
    o.deviceNameSnapshot = n.deviceName();
    o.assetNoSnapshot = n.assetNo();
    o.buildingId = n.buildingId();
    o.locationSnapshot = n.location().isEmpty() ? null : n.location();
    o.assigneeId = n.assigneeId();
    o.idempotencyKey = "event-" + n.eventId();
    insert(o, n.content());
    return new Brief(o.id, o.orderNo);
  }

  @Override
  public Brief find(long eventId) {
    Order o = orders.ofEvent(eventId);
    return o == null ? null : new Brief(o.id, o.orderNo);
  }

  @Override
  public Map<Long, Integer> openCounts() {
    return orders.loads(OffsetDateTime.now()).stream().collect(Collectors.toMap(OrderMapper.Load::assigneeId, OrderMapper.Load::openCount));
  }

  @Override
  @Transactional
  public void returned(long eventId, String reason) {
    Order o = orders.lockOpenOfEvent(eventId);
    orders.reopen(o.id);
    log(o, "复核退回", reason, OffsetDateTime.now(), null);
    notifier.send("work_order", o.id, List.of(o.assigneeId), "复核退回：" + o.title + stamp(), reason);
  }

  @Override
  @Transactional
  public void completed(long eventId) {
    Order o = orders.lockOpenOfEvent(eventId);
    OffsetDateTime now = OffsetDateTime.now();
    complete(o, now);
    log(o, "完成", null, now, null);
  }

  @Override
  @Transactional
  public void closed(long eventId, String reason) {
    Order o = orders.lockOpenOfEvent(eventId);
    if (o != null) close(o, reason);
  }
}
