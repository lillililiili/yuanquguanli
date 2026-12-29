package com.hengyuan.park.m05work;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m04event.EventFlow;
import com.hengyuan.park.m05work.Enums.*;
import com.hengyuan.park.m05work.Tables.*;
import com.hengyuan.park.m05work.WorkOrderController.*;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 工单查询和现场处置。状态表见 CONTEXT.md 第 3.2 节。 */
@Service
class WorkOrderService {
  private static final Map<String, String> SORTABLE = Map.of("createdAt", "created_at", "completedAt", "completed_at",
      "orderNo", "order_no");
  private final OrderMapper orders;
  private final LogMapper logs;
  private final OrderBook book;
  private final EventFlow events;
  private final FileService files;
  private final DeviceControl devices;

  WorkOrderService(OrderMapper orders, LogMapper logs, OrderBook book, EventFlow events, FileService files,
      DeviceControl devices) {
    this.orders = orders;
    this.logs = logs;
    this.book = book;
    this.events = events;
    this.files = files;
    this.devices = devices;
  }

  // ———— 查询 ————

  PageResult<OrderView> mine(Status status, PageQuery q) {
    Page<Order> page = q.toPage(SORTABLE, "-createdAt");
    orders.selectPage(page, Wrappers.<Order>query().eq("assignee_id", Auth.user().id()).eq(status != null, "status", status));
    return PageResult.of(page, OrderView::new);
  }

  OrderDetail detail(long id) {
    Order o = orders.selectById(id);
    if (o == null || !OrderAccess.visible(o, Auth.user())) throw BizException.notFound();
    return detail(o);
  }

  private OrderDetail detail(Order o) {
    return new OrderDetail(o, logs.of(o.id).stream().map(LogView::of).toList(), files.of(OrderAccess.BIZ, o.id), allowed(o, Auth.user()));
  }

  private static List<Action> allowed(Order o, CurrentUser u) {
    if (o.assigneeId != u.id()) return List.of();
    if (o.status == Status.PENDING_ACCEPT) return List.of(Action.ACCEPT);
    if (o.status != Status.PROCESSING || o.submittedAt != null) return List.of();
    return List.of(o.arrivedAt == null ? Action.ARRIVE : Action.SUBMIT);
  }

  // ———— 现场处置，只有负责人本人能做 ————

  /** 手机断网补传时会重发。这一步已经记过就返回 null，不再做一遍。 */
  private Order lockMine(long id, int version, String key, Action want) {
    Order seen = orders.selectById(id);
    if (seen == null || seen.assigneeId != Auth.user().id()) throw BizException.notFound();
    if (seen.eventId != null) events.lock(seen.eventId);
    Order o = orders.lock(id);
    LogTarget.set("工单", o.orderNo, o.title);
    if (o.assigneeId != Auth.user().id()) throw BizException.notFound();
    Long done = logs.orderOf(key);
    if (done != null) {
      if (done != id) throw new BizException(ErrorCode.BAD_REQUEST, "防重复编号用过了，请刷新后再试");
      return null;
    }
    if (o.version != version) throw new BizException(ErrorCode.VERSION_CONFLICT);
    if (!allowed(o, Auth.user()).contains(want)) {
      throw new BizException(ErrorCode.WRONG_STATUS, "工单现在是“" + o.status.text() + "”，不能这样操作，请刷新");
    }
    return o;
  }

  /** 手机时间可能不准：不早于上一步，不晚于现在。 */
  private static OffsetDateTime sane(OffsetDateTime at, OffsetDateTime previous) {
    OffsetDateTime now = OffsetDateTime.now();
    if (at == null || at.isAfter(now)) return now;
    return previous != null && at.isBefore(previous) ? previous : at;
  }

  @Transactional
  OrderDetail accept(long id, StepRequest q, String key) {
    Order o = lockMine(id, q.version(), key, Action.ACCEPT);
    if (o == null) return detail(id);
    o.status = Status.PROCESSING;
    o.acceptedAt = sane(q.happenedAt(), o.createdAt);
    book.save(o);
    book.log(o, "接单", null, o.acceptedAt, key);
    if (o.eventId != null) events.accepted(o.eventId, o.acceptedAt);
    if (o.deviceId != null) devices.changeOpenRepairs(o.deviceId, 1);
    return detail(o);
  }

  @Transactional
  OrderDetail arrive(long id, StepRequest q, String key) {
    Order o = lockMine(id, q.version(), key, Action.ARRIVE);
    if (o == null) return detail(id);
    o.arrivedAt = sane(q.happenedAt(), o.acceptedAt);
    book.save(o);
    book.log(o, "到场", null, o.arrivedAt, key);
    if (o.eventId != null) events.arrived(o.eventId, o.arrivedAt);
    return detail(o);
  }

  @Transactional
  OrderDetail submit(long id, SubmitRequest q, String key) {
    Order o = lockMine(id, q.version(), key, Action.SUBMIT);
    if (o == null) return detail(id);
    o.result = q.result().strip();
    o.submittedAt = sane(q.happenedAt(), o.arrivedAt);
    files.bind(q.fileIds(), OrderAccess.BIZ, id, Auth.user());
    if (o.eventId != null) {
      book.save(o);
      events.submitted(o.eventId, o.result, o.submittedAt);
    } else {
      book.complete(o, o.submittedAt);
    }
    book.log(o, "提交结果", o.result, o.submittedAt, key);
    return detail(o);
  }
}
