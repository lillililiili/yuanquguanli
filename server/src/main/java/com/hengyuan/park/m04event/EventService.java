package com.hengyuan.park.m04event;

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
import com.hengyuan.park.common.contract.EventDirectory;
import com.hengyuan.park.common.contract.SystemSettings;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m04event.Enums.*;
import com.hengyuan.park.m04event.Tables.SignalMapper.SnapshotRow;
import com.hengyuan.park.m04event.Tables.*;
import com.hengyuan.park.m04event.Views.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 事件怎么走只写在这里。状态表见 CONTEXT.md 第 3.1 节。 */
@Service
class EventService implements EventFlow, EventDirectory {
  static final Set<String> HANDLER_ROLES = Set.of("MAINTAINER", "SECURITY_GUARD");
  private static final Map<String, String> SORTABLE = Map.of("occurredAt", "occurred_at", "archivedAt", "archived_at",
      "eventNo", "event_no");
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyyMMdd");

  private final EventMapper events;
  private final AnalysisMapper analyses;
  private final TimelineMapper timelines;
  private final LinkageMapper linkages;
  private final SignalMapper signals;
  private final EventOrders orders;
  private final Notifier notifier;
  private final UserDirectory users;
  private final AssetDirectory assets;
  private final DeviceControl devices;
  private final PushHub push;
  private final SystemSettings settings;
  private final FileService files;
  private final JsonMapper json;

  EventService(EventMapper events, AnalysisMapper analyses, TimelineMapper timelines, LinkageMapper linkages, SignalMapper signals,
      EventOrders orders, Notifier notifier, UserDirectory users, AssetDirectory assets, DeviceControl devices,
      PushHub push, SystemSettings settings, FileService files, JsonMapper json) {
    this.events = events;
    this.analyses = analyses;
    this.timelines = timelines;
    this.linkages = linkages;
    this.signals = signals;
    this.orders = orders;
    this.notifier = notifier;
    this.users = users;
    this.assets = assets;
    this.devices = devices;
    this.push = push;
    this.settings = settings;
    this.files = files;
    this.json = json;
  }

  // ———— 查询 ————

  PageResult<EventView> list(EventFilter f, PageQuery q) {
    Page<Event> page = q.toPage(SORTABLE, "-occurredAt");
    events.selectPage(page, where(f, Auth.user()));
    return PageResult.of(page, EventView::new);
  }

  Counts counts(EventFilter f) {
    Map<Status, Integer> by = new EnumMap<>(Status.class);
    for (Status s : Status.values()) by.put(s, 0);
    int total = 0;
    for (Map<String, Object> row : events.selectMaps(where(f.withoutStatus(), Auth.user())
        .select("status", "count(*) AS total").groupBy("status"))) {
      int n = ((Number) row.get("total")).intValue();
      by.put(Status.valueOf((String) row.get("status")), n);
      total += n;
    }
    return new Counts(by, total);
  }

  /** 列表、统计、导出用同一组条件和同一个数据范围。 */
  private static QueryWrapper<Event> where(EventFilter f, CurrentUser u) {
    String word = f.keyword() == null ? "" : f.keyword().strip();
    Long only = u.ownerFilter();
    return Wrappers.<Event>query()
        .eq(only != null, "assignee_id", only)
        .apply(!word.isEmpty(), "position(lower({0}) in lower(concat_ws(' ', event_no, title, building_name_snapshot, "
            + "floor_name_snapshot, room_name_snapshot, device_name_snapshot, asset_no_snapshot))) > 0", word)
        .eq(f.status() != null, "status", f.status())
        .ne(f.scope() == Scope.OPEN, "status", Status.ARCHIVED)
        .eq(f.scope() == Scope.ARCHIVED, "status", Status.ARCHIVED)
        .eq(f.category() != null, "category", f.category())
        .eq(f.level() != null, "level", f.level())
        .eq(f.buildingId() != null, "building_id", f.buildingId())
        .eq(f.deviceId() != null, "device_id", f.deviceId())
        .ge(f.startAt() != null, "occurred_at", f.startAt())
        .lt(f.endAt() != null, "occurred_at", f.endAt())
        .eq(f.closeType() != null, "close_type", f.closeType());
  }

  EventDetail detail(long id) {
    Event e = events.selectById(id);
    if (e == null || !Auth.user().canSeeOwnedBy(e.assigneeId)) throw BizException.notFound();
    return detail(e);
  }

  private EventDetail detail(Event e) {
    EventOrders.Brief order = orders.find(e.id);
    Analysis a = analyses.latest(e.id);
    return new EventDetail(e, order, a == null ? null : view(a),
        timelines.of(e.id).stream().map(TimelineView::of).toList(),
        linkages.of(e.id).stream().map(LinkageView::of).toList(),
        order == null ? List.of() : files.of("work_order", order.id()),
        signals.snapshots(e.id).stream().map(this::view).toList(), allowed(e, Auth.user()),
        e.status != Status.ARCHIVED && signals.stillActive(e.id), e.status == Status.ARCHIVED ? null : signals.currentValue(e.id),
        signals.ofEvent(e.id), e.status == Status.PENDING_NOTIFY ? defaultReceivers(e.level) : List.of(), impact(e));
  }

  private List<Long> defaultReceivers(Level level) {
    List<Long> set = settings.notifyReceivers(level.name());
    return users.withPermission(Permission.EVENT_VIEW).stream().map(UserBrief::id).filter(set::contains).toList();
  }

  private Impact impact(Event e) {
    if (e.buildingId == null) return null;
    String scope = e.roomId != null ? "同一房间" : e.floorId != null ? "同一楼层" : "整栋楼";
    SignalMapper.Around n = signals.around(e.buildingId, e.floorId, e.roomId);
    return new Impact(scope, n.total(), n.alarm(), n.offline());
  }

  private SnapshotView view(SnapshotRow s) {
    return new SnapshotView(s.fileId(), "/api/v1/files/" + s.fileId(), s.cameraName(), s.capturedAt(),
        s.box() == null ? null : json.readValue(s.box(), new TypeReference<List<BigDecimal>>() {}));
  }

  private AnalysisView view(Analysis a) {
    return new AnalysisView(a.version, a.riskLevel, a.riskScore, a.summary,
        a.causes == null ? List.of() : json.readValue(a.causes, new TypeReference<List<Cause>>() {}),
        a.suggestions == null ? List.of() : json.readValue(a.suggestions, new TypeReference<List<String>>() {}),
        a.source, a.modelNameSnapshot, a.confirmedAt);
  }

  private static List<Action> allowed(Event e, CurrentUser u) {
    if (!u.can(Permission.EVENT_DISPATCH) || e.status == Status.ARCHIVED) return List.of();
    List<Action> list = new ArrayList<>();
    list.add(Action.ANALYZE);
    switch (e.status) {
      case PENDING_NOTIFY -> list.add(Action.NOTIFY);
      case PENDING_DISPATCH -> list.add(Action.DISPATCH);
      case PENDING_REVIEW -> list.add(Action.REVIEW);
      case PENDING_ARCHIVE -> list.add(Action.ARCHIVE);
      default -> { }
    }
    list.add(Action.FALSE_ALARM);
    return list;
  }

  List<Person> people() {
    Map<Long, Integer> open = orders.openCounts();
    return users.withPermission(Permission.EVENT_VIEW).stream().map(u -> new Person(u.id(), u.realName(), u.departmentName(),
        HANDLER_ROLES.contains(u.roleCode()), open.getOrDefault(u.id(), 0))).toList();
  }

  @Override
  public List<OpenEvent> open() {
    return events.selectList(where(new EventFilter(null, null, Scope.OPEN, null, null, null, null, null, null, null), Auth.user())
        .orderByDesc("occurred_at", "id")).stream()
        .map(e -> new OpenEvent(e.id, e.eventNo, e.title, e.category.name(), e.category.text(), e.level.name(), e.level.text(),
            e.status.name(), e.status.text(), e.deviceId, e.buildingId, e.floorId, e.roomId, e.place().isEmpty() ? null : e.place(),
            e.occurredAt)).toList();
  }

  // ———— 新建 ————

  /** 新事件要存的东西。device、place 二选一，都没有也行。 */
  record NewEvent(String title, Category category, Level level, Source source, String dedupKey, DeviceBrief device,
      Place place, BigDecimal value, BigDecimal threshold, String unit, Integer ruleVersion, OffsetDateTime occurredAt,
      String note, String idempotencyKey) {}

  /** 要在事务里调，调之前先 events.queue()。 */
  Event insert(NewEvent n) {
    OffsetDateTime now = OffsetDateTime.now();
    Event e = new Event();
    String prefix = "EV-" + LocalDate.now(JsonConfig.BEIJING).format(DAY) + "-";
    e.eventNo = prefix + String.format("%03d", events.lastNo(prefix) + 1);
    e.title = NotificationService.cut(n.title(), 120);
    e.category = n.category();
    e.level = n.level();
    e.source = n.source();
    e.status = Status.PENDING_ANALYSIS;
    e.dedupKey = n.dedupKey();
    e.signalCount = 1;
    e.returnCount = 0;
    e.version = 0;
    Place p = n.place();
    if (n.device() != null) {
      e.deviceId = n.device().id();
      e.deviceNameSnapshot = n.device().name();
      e.assetNoSnapshot = n.device().assetNo();
      // 设备没登记在哪栋楼，就用报的人写的地点
      if (p == null || n.device().place() != null && n.device().place().buildingId() != null) p = n.device().place();
    }
    if (p != null) {
      e.buildingId = p.buildingId();
      e.floorId = p.floorId();
      e.roomId = p.roomId();
      e.buildingNameSnapshot = p.buildingName();
      e.floorNameSnapshot = p.floorName();
      e.roomNameSnapshot = p.roomName();
    }
    e.triggerValueSnapshot = n.value();
    e.thresholdSnapshot = n.threshold();
    e.unitSnapshot = n.unit();
    e.ruleVersionSnapshot = n.ruleVersion();
    e.occurredAt = n.occurredAt();
    e.idempotencyKey = n.idempotencyKey();
    events.insert(e);
    record(e, null, "发现", n.note(), n.occurredAt().isAfter(now) ? now : n.occurredAt());
    for (String action : linkageOf(e.category)) {
      Linkage l = new Linkage();
      l.eventId = e.id;
      l.action = action;
      l.status = LinkageStatus.NOT_CONNECTED;
      linkages.insert(l);
    }
    if (e.deviceId != null) devices.changeOpenAlarms(e.deviceId, 1);
    CurrentUser me = Auth.userOrNull();
    // 值班调度都要知道，再加上系统设置里这个等级要通知的人
    List<Long> receivers = Stream.concat(users.withPermission(Permission.EVENT_DISPATCH).stream().map(UserBrief::id),
        settings.notifyReceivers(e.level.name()).stream()).filter(id -> me == null || me.id() != id).toList();
    notifier.send("event", e.id, receivers, "新事件：" + e.title, where(e) + "等级" + e.level.text() + "，待研判。");
    publish("created", e);
    return e;
  }

  /** 视频、门禁、广播都还没接上（docs/01 的 Q07），先记“未接入”。 */
  private static List<String> linkageOf(Category c) {
    return switch (c) {
      case FIRE -> List.of("调取现场视频", "打开疏散门禁", "应急广播");
      case SECURITY -> List.of("调取现场视频", "现场广播");
      default -> List.of("调取现场视频");
    };
  }

  @Transactional
  EventDetail create(CreateRequest q, String key) {
    DeviceBrief device = null;
    Place place = null;
    if (q.deviceId() != null) {
      device = assets.device(q.deviceId());
      if (device == null) throw BizException.field("deviceId", "没有这台设备");
    } else if (q.buildingId() == null && q.outdoorPlace() != null && !q.outdoorPlace().isBlank()) {
      place = Place.outdoor(q.outdoorPlace().strip());
    } else {
      if (q.buildingId() == null) throw BizException.field("buildingId", "请选位置");
      place = assets.place(q.buildingId(), q.floorId(), q.roomId());
      if (place == null) throw BizException.field("buildingId", "楼栋、楼层、房间对不上，请重新选");
    }
    OffsetDateTime at = q.occurredAt() == null ? OffsetDateTime.now() : q.occurredAt();
    if (at.isAfter(OffsetDateTime.now().plusMinutes(1))) throw BizException.field("occurredAt", "发现时间不能晚于现在");
    events.queue();
    Event e = insert(new NewEvent(q.title().strip(), q.category(), q.level(), Source.MANUAL, "MANUAL:" + UUID.randomUUID(),
        device, place, null, null, null, null, at, null, key));
    LogTarget.set("事件", e.eventNo, e.title);
    return detail(e);
  }

  // ———— 值班调度的操作 ————

  private Event lockFor(long id, int version, String what, Status... from) {
    Event e = events.lock(id);
    if (e == null || !Auth.user().canSeeOwnedBy(e.assigneeId)) throw BizException.notFound();
    LogTarget.set("事件", e.eventNo, e.title);
    if (e.version != version) throw new BizException(ErrorCode.VERSION_CONFLICT);
    if (from.length == 0 ? e.status == Status.ARCHIVED : !Arrays.asList(from).contains(e.status)) {
      throw new BizException(ErrorCode.WRONG_STATUS, "事件现在是“" + e.status.text() + "”，不能" + what);
    }
    return e;
  }

  @Transactional
  EventDetail analyze(long id, AnalysisRequest q) {
    Event e = lockFor(id, q.version(), "研判");
    BigDecimal sum = q.causes() == null ? BigDecimal.ZERO
        : q.causes().stream().map(Cause::weightPct).filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add);
    if (sum.compareTo(new BigDecimal(100)) > 0) throw BizException.field("causes", "原因占比加起来不能超过 100%");
    Analysis last = analyses.latest(id);
    CurrentUser me = Auth.user();
    Analysis a = new Analysis();
    a.eventId = id;
    a.version = last == null ? 1 : last.version + 1;
    a.riskLevel = q.riskLevel();
    a.summary = q.summary().strip();
    a.causes = q.causes() == null ? null : json.writeValueAsString(q.causes());
    a.suggestions = q.suggestions() == null ? null : json.writeValueAsString(q.suggestions());
    // 用模型草稿改的，带着模型名称
    a.modelNameSnapshot = q.modelName() == null || q.modelName().isBlank() ? null : q.modelName().strip();
    a.source = a.modelNameSnapshot == null ? AnalysisSource.MANUAL : AnalysisSource.MODEL;
    a.confirmedBy = me.id();
    a.confirmedAt = OffsetDateTime.now();
    analyses.insert(a);
    boolean first = e.status == Status.PENDING_ANALYSIS;
    move(e, first ? Status.PENDING_NOTIFY : e.status, first ? "研判" : "重新研判",
        a.riskLevel.text() + "风险。" + a.summary, a.confirmedAt);
    return detail(e);
  }

  @Transactional
  EventDetail notify(long id, NotifyRequest q) {
    if (q.channels() != null && q.channels().contains(Channel.SMS)) {
      throw BizException.field("channels", "短信还没接入，请用站内通知");
    }
    if (!settings.notifyChannels().contains(Channel.IN_APP.name())) {
      throw BizException.field("channels", "站内通知关着，请找管理员在系统设置里打开");
    }
    Event e = lockFor(id, q.version(), "发通知", Status.PENDING_NOTIFY);
    List<Long> ids = q.receiverIds().stream().distinct().toList();
    Map<Long, String> names = new java.util.HashMap<>();
    users.withPermission(Permission.EVENT_VIEW).forEach(u -> names.put(u.id(), u.realName()));
    if (!names.keySet().containsAll(ids)) throw BizException.field("receiverIds", "有人已停用或没有事件权限，请重新选");
    Analysis a = analyses.latest(id);
    notifier.send("event", id, ids, "预警：" + e.title, where(e) + "等级" + e.level.text() + "。" + (a == null ? "" : a.summary));
    move(e, Status.PENDING_DISPATCH, "通知", "站内通知 " + String.join("、", ids.stream().map(names::get).toList()),
        OffsetDateTime.now());
    return detail(e);
  }

  @Transactional
  EventDetail dispatch(long id, DispatchRequest q) {
    Event e = lockFor(id, q.version(), "派单", Status.PENDING_DISPATCH);
    UserBrief u = handler(q.assigneeId());
    assign(e, u);
    e.dispatchedAt = OffsetDateTime.now();
    String content = q.content() == null || q.content().isBlank() ? null : q.content().strip();
    EventOrders.Brief order = orders.create(new EventOrders.NewOrder(e.id, e.eventNo, e.title, content, e.deviceId,
        e.buildingId, e.deviceNameSnapshot, e.assetNoSnapshot, e.place(), u.id()));
    move(e, Status.PENDING_ACCEPT, "派单", "派给" + u.realName() + "，工单 " + order.orderNo()
        + (content == null ? "" : "。" + content), e.dispatchedAt);
    return detail(e);
  }

  @Override
  public Map<Long, Trigger> triggers(Collection<Long> eventIds) {
    if (eventIds.isEmpty()) return Map.of();
    return events.selectByIds(eventIds).stream().collect(Collectors.toMap(e -> e.id, e -> new Trigger(e.level.name(), e.level.text(),
        Views.plain(e.triggerValueSnapshot), Views.plain(e.thresholdSnapshot), e.unitSnapshot)));
  }

  @Override
  public List<UserBrief> handlers() {
    return users.withPermission(Permission.EVENT_VIEW).stream().filter(u -> HANDLER_ROLES.contains(u.roleCode())).toList();
  }

  @Override
  public UserBrief handler(long id) {
    return handlers().stream().filter(u -> u.id() == id).findFirst()
        .orElseThrow(() -> BizException.field("assigneeId", "只能派给在岗的运维人员或安保人员"));
  }

  private static void assign(Event e, UserBrief u) {
    e.assigneeId = u.id();
    e.assigneeNameSnapshot = u.realName();
    e.assigneeDeptSnapshot = u.departmentName();
  }

  @Transactional
  EventDetail review(long id, ReviewRequest q) {
    String comment = q.comment() == null || q.comment().isBlank() ? null : q.comment().strip();
    if (!q.passed() && comment == null) throw BizException.field("comment", "请填退回原因");
    Event e = lockFor(id, q.version(), "复核", Status.PENDING_REVIEW);
    e.reviewedAt = OffsetDateTime.now();
    e.reviewedBy = Auth.user().id();
    e.reviewComment = comment == null ? "" : comment;
    if (q.passed()) {
      move(e, Status.PENDING_ARCHIVE, "复核通过", comment, e.reviewedAt);
    } else {
      e.returnCount++;
      orders.returned(id, comment);
      move(e, Status.HANDLING, "复核退回", comment, e.reviewedAt);
    }
    return detail(e);
  }

  @Transactional
  EventDetail archive(long id, ArchiveRequest q) {
    Event e = lockFor(id, q.version(), "归档", Status.PENDING_ARCHIVE);
    orders.completed(id);
    close(e, CloseType.HANDLED, "归档", null);
    return detail(e);
  }

  @Transactional
  EventDetail falseAlarm(long id, FalseAlarmRequest q) {
    Event e = lockFor(id, q.version(), "按误报归档");
    e.falseAlarmReason = q.reason().strip();
    orders.closed(id, "误报");
    close(e, CloseType.FALSE_ALARM, "误报归档", e.falseAlarmReason);
    return detail(e);
  }

  private void close(Event e, CloseType type, String action, String content) {
    e.closeType = type;
    e.archivedAt = OffsetDateTime.now();
    e.archivedBy = Auth.user().id();
    move(e, Status.ARCHIVED, action, content, e.archivedAt);
    if (e.deviceId != null) devices.changeOpenAlarms(e.deviceId, -1);
  }

  // ———— 现场处置，M05 调 ————

  @Override
  public void lock(long eventId) {
    events.lock(eventId);
  }

  private Event field(long id, String what, Status from) {
    Event e = events.lock(id);
    if (e.status != from) {
      throw new BizException(ErrorCode.WRONG_STATUS, "事件现在是“" + e.status.text() + "”，不能" + what);
    }
    return e;
  }

  @Override
  @Transactional
  public void accepted(long eventId, OffsetDateTime at) {
    move(field(eventId, "接单", Status.PENDING_ACCEPT), Status.EN_ROUTE, "接单", null, at);
  }

  @Override
  @Transactional
  public void arrived(long eventId, OffsetDateTime at) {
    move(field(eventId, "登记到场", Status.EN_ROUTE), Status.HANDLING, "到场", null, at);
  }

  @Override
  @Transactional
  public void submitted(long eventId, String result, OffsetDateTime at) {
    Event e = field(eventId, "提交结果", Status.HANDLING);
    e.handleResult = result;
    e.handledAt = at;
    move(e, Status.PENDING_REVIEW, "提交结果", result, at);
    notifier.send("event", e.id, users.withPermission(Permission.EVENT_DISPATCH).stream().map(UserBrief::id).toList(),
        "待复核：" + e.title + (e.returnCount == 0 ? "" : "（第 " + (e.returnCount + 1) + " 次提交）"),
        e.assigneeNameSnapshot + "已提交处置结果，请复核。");
  }

  @Override
  @Transactional
  public void reassigned(long eventId, long assigneeId, String reason) {
    Event e = field(eventId, "改派", Status.PENDING_ACCEPT);
    UserBrief u = handler(assigneeId);
    Long before = e.assigneeId;
    String from = e.assigneeNameSnapshot;
    assign(e, u);
    move(e, e.status, "改派", from + "改为" + u.realName() + "。" + reason, OffsetDateTime.now());
    push.publish("event", "removed", String.valueOf(e.id), null, c -> c.id() == before && !c.canSeeOwnedBy(e.assigneeId));
  }

  // ———— 公用 ————

  /** 改状态、记过程、推送。事件行已经锁住。 */
  void move(Event e, Status to, String action, String content, OffsetDateTime at) {
    Status from = e.status;
    e.status = to;
    if (events.updateById(e) == 0) throw new BizException(ErrorCode.VERSION_CONFLICT);
    record(e, from, action, content, at);
    publish("updated", e);
  }

  void record(Event e, Status from, String action, String content, OffsetDateTime at) {
    CurrentUser u = Auth.userOrNull();
    Timeline t = new Timeline();
    t.eventId = e.id;
    t.fromStatus = from;
    t.toStatus = e.status;
    t.action = action;
    t.content = content == null ? null : NotificationService.cut(content, 1000);
    t.operatorId = u == null ? null : u.id();
    t.operatorNameSnapshot = u == null ? "系统" : u.realName();
    t.happenedAt = at;
    timelines.insert(t);
  }

  void publish(String type, Event e) {
    Long owner = e.assigneeId;
    push.publish("event", type, String.valueOf(e.id), new EventView(e), u -> u.canSeeOwnedBy(owner));
  }

  /** 放在通知开头，例：1号配电房 1F，温度传感器， */
  private static String where(Event e) {
    String p = e.place();
    String d = e.deviceNameSnapshot;
    if (p.isEmpty()) return d == null ? "" : d + "，";
    return d == null ? p + "，" : p + "，" + d + "，";
  }
}
