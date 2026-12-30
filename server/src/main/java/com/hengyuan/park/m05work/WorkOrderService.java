package com.hengyuan.park.m05work;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.DeviceBrief;
import com.hengyuan.park.common.contract.AssetDirectory.Place;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m04event.EventFlow;
import com.hengyuan.park.m05work.Enums.*;
import com.hengyuan.park.m05work.Tables.*;
import com.hengyuan.park.m05work.WorkOrderController.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 工单查询和现场处置。状态表见 CONTEXT.md 第 3.2 节。 */
@Service
class WorkOrderService {
  private static final Map<String, String> SORTABLE = Map.of("createdAt", "created_at", "completedAt", "completed_at",
      "orderNo", "order_no");
  private static final List<Status> OPEN = List.of(Status.PENDING_ACCEPT, Status.PROCESSING);
  private final OrderMapper orders;
  private final LogMapper logs;
  private final OrderBook book;
  private final EventFlow events;
  private final FileService files;
  private final DeviceControl devices;
  private final AssetDirectory assets;

  WorkOrderService(OrderMapper orders, LogMapper logs, OrderBook book, EventFlow events, FileService files,
      DeviceControl devices, AssetDirectory assets) {
    this.orders = orders;
    this.logs = logs;
    this.book = book;
    this.events = events;
    this.files = files;
    this.devices = devices;
    this.assets = assets;
  }

  // ———— 查询 ————

  PageResult<OrderView> list(OrderFilter f, PageQuery q) {
    Page<Order> page = q.toPage(SORTABLE, "-createdAt");
    orders.selectPage(page, where(f));
    return views(page);
  }

  private PageResult<OrderView> views(Page<Order> page) {
    Map<Long, EventFlow.Trigger> t = events.triggers(page.getRecords().stream().map(o -> o.eventId).filter(Objects::nonNull).toList());
    return PageResult.of(page, o -> new OrderView(o).with(o.eventId == null ? null : t.get(o.eventId)));
  }

  /** 平均用时只算已完成的，从派单到完成。 */
  Counts counts(OrderFilter f) {
    Map<Status, Integer> by = new EnumMap<>(Status.class);
    for (Status s : Status.values()) by.put(s, 0);
    int total = 0;
    BigDecimal avg = null;
    for (Map<String, Object> row : orders.selectMaps(where(f.withoutStatus()).select("status", "count(*) AS total",
        "round(avg(extract(epoch FROM completed_at - created_at)) / 60, 1) AS minutes").groupBy("status"))) {
      Status s = Status.valueOf((String) row.get("status"));
      int n = ((Number) row.get("total")).intValue();
      by.put(s, n);
      total += n;
      if (s == Status.COMPLETED) avg = (BigDecimal) row.get("minutes");
    }
    return new Counts(by, total, avg);
  }

  /** 列表、统计、导出用同一组条件和同一个数据范围。 */
  private static QueryWrapper<Order> where(OrderFilter f) {
    String word = f.keyword() == null ? "" : f.keyword().strip();
    Long only = Auth.user().ownerFilter();
    return Wrappers.<Order>query()
        .eq(only != null, "assignee_id", only)
        .apply(!word.isEmpty(), "position(lower({0}) in lower(concat_ws(' ', order_no, event_no_snapshot, title, "
            + "device_name_snapshot, asset_no_snapshot, location_snapshot, assignee_name_snapshot))) > 0", word)
        .eq(f.type() != null, "type", f.type())
        .eq(f.status() != null, "status", f.status())
        .eq(f.assigneeId() != null, "assignee_id", f.assigneeId())
        .ge(f.startAt() != null, "created_at", f.startAt())
        .lt(f.endAt() != null, "created_at", f.endAt());
  }

  /** 每个能派单的人手上几单、今天完成几单。 */
  List<Workload> team() {
    CurrentUser me = Auth.user();
    Map<Long, OrderMapper.Load> loads = loads();
    return events.handlers().stream().filter(u -> me.canSeeOwnedBy(u.id())).map(u -> {
      OrderMapper.Load l = loads.get(u.id());
      return new Workload(u.id(), u.realName(), u.departmentName(), l == null ? 0 : l.openCount(), l == null ? 0 : l.doneToday());
    }).toList();
  }

  private Map<Long, OrderMapper.Load> loads() {
    OffsetDateTime today = LocalDate.now(JsonConfig.BEIJING).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    return orders.loads(today).stream().collect(Collectors.toMap(OrderMapper.Load::assigneeId, l -> l));
  }

  MyCounts myCounts() {
    OrderMapper.Load l = loads().get(Auth.user().id());
    return l == null ? new MyCounts(0, 0, 0) : new MyCounts(l.openCount() + l.doneToday(), l.openCount(), l.doneToday());
  }

  /** open 为真只要没结束的，为假只要结束了的。 */
  PageResult<OrderView> mine(Status status, Boolean open, PageQuery q) {
    Page<Order> page = q.toPage(SORTABLE, "-createdAt");
    orders.selectPage(page, Wrappers.<Order>query().eq("assignee_id", Auth.user().id()).eq(status != null, "status", status)
        .in(Boolean.TRUE.equals(open), "status", OPEN).notIn(Boolean.FALSE.equals(open), "status", OPEN));
    return views(page);
  }

  OrderDetail detail(long id) {
    Order o = orders.selectById(id);
    if (o == null || !OrderAccess.visible(o, Auth.user())) throw BizException.notFound();
    return detail(o);
  }

  private OrderDetail detail(Order o) {
    OrderDetail d = new OrderDetail(o, logs.of(o.id).stream().map(LogView::of).toList(), files.of(OrderAccess.BIZ, o.id), allowed(o, Auth.user()));
    if (o.eventId != null) d.with(events.triggers(List.of(o.eventId)).get(o.eventId));
    return d;
  }

  private static List<Action> allowed(Order o, CurrentUser u) {
    List<Action> list = new ArrayList<>();
    if (o.assigneeId == u.id()) {
      if (o.status == Status.PENDING_ACCEPT) list.add(Action.ACCEPT);
      if (o.status == Status.PROCESSING && o.submittedAt == null) list.add(o.arrivedAt == null ? Action.ARRIVE : Action.SUBMIT);
    }
    if (u.can(Permission.EVENT_DISPATCH)) {
      if (o.status == Status.PENDING_ACCEPT) list.add(Action.REASSIGN);
      // 事件工单跟着事件走，误报在事件里归档
      if (o.eventId == null && (o.status == Status.PENDING_ACCEPT || o.status == Status.PROCESSING)) list.add(Action.CLOSE);
    }
    return list;
  }

  // ———— 值班调度 ————

  @Transactional
  OrderDetail create(CreateRequest q, String key) {
    if (q.type() == Type.EVENT) throw BizException.field("type", "事件处置的工单请在事件里派单");
    events.handler(q.assigneeId());
    Order o = new Order();
    o.type = q.type();
    o.title = q.title().strip();
    o.content = q.content() == null || q.content().isBlank() ? null : q.content().strip();
    o.assigneeId = q.assigneeId();
    o.idempotencyKey = key;
    if (q.deviceId() != null) {
      DeviceBrief d = assets.device(q.deviceId());
      if (d == null) throw BizException.field("deviceId", "没有这台设备");
      book.at(o, d);
    } else if (q.buildingId() != null) {
      Place p = assets.place(q.buildingId(), q.floorId(), q.roomId());
      if (p == null) throw BizException.field("buildingId", "楼栋、楼层、房间对不上，请重新选");
      book.at(o, p);
    } else if (q.outdoorPlace() != null && !q.outdoorPlace().isBlank()) {
      book.at(o, Place.outdoor(q.outdoorPlace().strip()));
    }
    book.insert(o, o.content);
    LogTarget.set("工单", o.orderNo, o.title);
    return detail(o);
  }

  private Order lockFor(long id, int version, Action want, String what) {
    Order seen = orders.selectById(id);
    if (seen == null || !OrderAccess.visible(seen, Auth.user())) throw BizException.notFound();
    if (seen.eventId != null) events.lock(seen.eventId);
    Order o = orders.lock(id);
    LogTarget.set("工单", o.orderNo, o.title);
    if (o.version != version) throw new BizException(ErrorCode.VERSION_CONFLICT);
    if (!allowed(o, Auth.user()).contains(want)) {
      throw new BizException(ErrorCode.WRONG_STATUS, want == Action.CLOSE && o.eventId != null
          ? "这是事件工单，误报请到事件里归档" : "工单现在是“" + o.statusText() + "”，不能" + what);
    }
    return o;
  }

  @Transactional
  OrderDetail reassign(long id, ReassignRequest q) {
    Order o = lockFor(id, q.version(), Action.REASSIGN, "改派");
    UserBrief u = events.handler(q.assigneeId());
    if (u.id().equals(o.assigneeId)) throw BizException.field("assigneeId", "已经是" + u.realName() + "负责，请选别人");
    String reason = q.reason().strip();
    String from = o.assigneeNameSnapshot;
    long before = o.assigneeId;
    o.assigneeId = u.id();
    o.assigneeNameSnapshot = u.realName();
    o.assigneeDeptSnapshot = u.departmentName();
    o.dispatchedBy = Auth.user().id();
    book.save(o);
    book.log(o, "改派", from + "改为" + u.realName() + "。" + reason, OffsetDateTime.now(), null);
    if (o.eventId != null) events.reassigned(o.eventId, u.id(), reason);
    book.tellReassigned(o, before, reason);
    return detail(o);
  }

  @Transactional
  OrderDetail close(long id, CloseRequest q) {
    Order o = lockFor(id, q.version(), Action.CLOSE, "关闭");
    book.close(o, q.reason().strip());
    return detail(o);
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
      throw new BizException(ErrorCode.WRONG_STATUS, "工单现在是“" + o.statusText() + "”，不能这样操作，请刷新");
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
