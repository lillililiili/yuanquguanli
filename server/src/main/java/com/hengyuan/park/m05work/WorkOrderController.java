package com.hengyuan.park.m05work;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.file.FileController.FileView;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m04event.EventFlow;
import com.hengyuan.park.m05work.Enums.*;
import com.hengyuan.park.m05work.Tables.Order;
import com.hengyuan.park.m05work.Tables.OrderLog;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 工单。负责人不用另外授权，谁负责谁能打开。 */
@RestController
@RequestMapping("/api/v1/work-orders")
@LoginOnly
class WorkOrderController {
  private final WorkOrderService service;

  WorkOrderController(WorkOrderService service) {
    this.service = service;
  }

  static class OrderView {
    public final Long id;
    public final String orderNo;
    public final Type type;
    public final String title;
    public final String deviceName;
    public final String assetNo;
    public final String location;
    public final String assigneeName;
    public final String status;
    public final String statusText;
    public final OffsetDateTime createdAt;
    public final OffsetDateTime completedAt;
    public final Long durationMinutes;
    public final Long eventId;
    public final String eventNo;
    public final int version;
    /** 来自事件的才有：紧急程度、报警时的数。 */
    public String level;
    public String levelText;
    public BigDecimal triggerValue;
    public BigDecimal threshold;
    public String unit;

    OrderView with(EventFlow.Trigger t) {
      if (t != null) {
        level = t.level();
        levelText = t.levelText();
        triggerValue = t.value();
        threshold = t.threshold();
        unit = t.unit();
      }
      return this;
    }

    OrderView(Order o) {
      id = o.id;
      orderNo = o.orderNo;
      type = o.type;
      title = o.title;
      deviceName = o.deviceNameSnapshot;
      assetNo = o.assetNoSnapshot;
      location = o.locationSnapshot;
      assigneeName = o.assigneeNameSnapshot;
      status = o.status.name();
      statusText = o.statusText();
      createdAt = o.createdAt;
      completedAt = o.completedAt;
      durationMinutes = o.completedAt == null ? null : Duration.between(o.createdAt, o.completedAt).toMinutes();
      eventId = o.eventId;
      eventNo = o.eventNoSnapshot;
      version = o.version;
    }
  }

  static final class OrderDetail extends OrderView {
    public final String content;
    public final String result;
    public final Long assigneeId;
    public final OffsetDateTime acceptedAt;
    public final OffsetDateTime arrivedAt;
    public final OffsetDateTime submittedAt;
    public final String closeReason;
    public final List<LogView> logs;
    public final List<FileView> files;
    public final List<Action> allowedActions;

    OrderDetail(Order o, List<LogView> logs, List<FileView> files, List<Action> allowedActions) {
      super(o);
      content = o.content;
      result = o.result;
      assigneeId = o.assigneeId;
      acceptedAt = o.acceptedAt;
      arrivedAt = o.arrivedAt;
      submittedAt = o.submittedAt;
      closeReason = o.closeReason;
      this.logs = logs;
      this.files = files;
      this.allowedActions = allowedActions;
    }
  }

  record LogView(String action, String content, String operatorName, OffsetDateTime happenedAt) {
    static LogView of(OrderLog l) {
      return new LogView(l.action, l.content, l.operatorNameSnapshot, l.happenedAt);
    }
  }

  record StepRequest(OffsetDateTime happenedAt, @NotNull Integer version) {}

  record SubmitRequest(@NotBlank(message = "请填处置结果") @Size(max = 1000, message = "结果最多 1000 个字") String result,
      @Size(max = 9, message = "最多 9 张照片") List<Long> fileIds, OffsetDateTime happenedAt, @NotNull Integer version) {}

  record OrderFilter(String keyword, Type type, Status status, Long assigneeId, OffsetDateTime startAt, OffsetDateTime endAt) {
    OrderFilter withoutStatus() {
      return new OrderFilter(keyword, type, null, assigneeId, startAt, endAt);
    }
  }

  record Counts(Map<Status, Integer> byStatus, int total, BigDecimal avgMinutes) {}

  record Workload(Long id, String realName, String departmentName, int openCount, int doneToday) {}

  /** 今日任务 = 手上没结束的 + 今天完成的。 */
  record MyCounts(int todayCount, int openCount, int doneToday) {}

  record CreateRequest(@NotNull(message = "请选类型") Type type,
      @NotBlank(message = "请填工单名称") @Size(max = 120, message = "名称最多 120 个字") String title,
      @Size(max = 1000, message = "内容最多 1000 个字") String content, Long deviceId,
      Long buildingId, Long floorId, Long roomId, @Size(max = 60, message = "地点最多 60 个字") String outdoorPlace,
      @NotNull(message = "请选负责人") Long assigneeId) {}

  record ReassignRequest(@NotNull(message = "请选负责人") Long assigneeId,
      @NotBlank(message = "请填改派原因") @Size(max = 300, message = "原因最多 300 个字") String reason, @NotNull Integer version) {}

  record CloseRequest(@NotBlank(message = "请填关闭原因") @Size(max = 300, message = "原因最多 300 个字") String reason,
      @NotNull Integer version) {}

  @RequirePermission(Permission.OPS_VIEW)
  @GetMapping
  ApiResponse<PageResult<OrderView>> list(OrderFilter f, PageQuery page) {
    return ApiResponse.ok(service.list(f, page));
  }

  @RequirePermission(Permission.OPS_VIEW)
  @GetMapping("/counts")
  ApiResponse<Counts> counts(OrderFilter f) {
    return ApiResponse.ok(service.counts(f));
  }

  @RequirePermission(Permission.OPS_VIEW)
  @GetMapping("/team")
  ApiResponse<List<Workload>> team() {
    return ApiResponse.ok(service.team());
  }

  @RequirePermission({Permission.OPS_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M05", value = "导出工单")
  @GetMapping("/export")
  void export(OrderFilter f, @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    ExcelExporter.write(res, "工单", List.of(
        new Column<>("工单号", 20, o -> o.orderNo),
        new Column<>("类型", 12, o -> o.type),
        new Column<>("名称", 32, o -> o.title),
        new Column<>("设备", 24, o -> o.deviceName),
        new Column<>("资产编号", 20, o -> o.assetNo),
        new Column<>("位置", 28, o -> o.location),
        new Column<>("负责人", 12, o -> o.assigneeName),
        new Column<>("状态", 10, o -> o.statusText),
        new Column<>("创建时间", 22, o -> o.createdAt),
        new Column<>("完成时间", 22, o -> o.completedAt),
        new Column<>("用时（分钟）", 14, o -> o.durationMinutes),
        new Column<OrderView>("事件编号", 20, o -> o.eventNo)),
        p -> service.list(f, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  @Idempotent
  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M05", value = "新建工单")
  @PostMapping
  ApiResponse<OrderDetail> create(@Valid @RequestBody CreateRequest q, @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.create(q, key));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M05", value = "改派工单")
  @PostMapping("/{id}/reassign")
  ApiResponse<OrderDetail> reassign(@PathVariable long id, @Valid @RequestBody ReassignRequest q) {
    return ApiResponse.ok(service.reassign(id, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M05", value = "关闭工单")
  @PostMapping("/{id}/close")
  ApiResponse<OrderDetail> close(@PathVariable long id, @Valid @RequestBody CloseRequest q) {
    return ApiResponse.ok(service.close(id, q));
  }

  @GetMapping("/mine")
  ApiResponse<PageResult<OrderView>> mine(@RequestParam(required = false) Status status,
      @RequestParam(required = false) Boolean open, PageQuery page) {
    return ApiResponse.ok(service.mine(status, open, page));
  }

  @GetMapping("/mine/counts")
  ApiResponse<MyCounts> myCounts() {
    return ApiResponse.ok(service.myCounts());
  }

  @GetMapping("/{id}")
  ApiResponse<OrderDetail> detail(@PathVariable long id) {
    return ApiResponse.ok(service.detail(id));
  }

  @Idempotent
  @LogAction(module = "M05", value = "接单")
  @PostMapping("/{id}/accept")
  ApiResponse<OrderDetail> accept(@PathVariable long id, @Valid @RequestBody StepRequest q,
      @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.accept(id, q, key));
  }

  @Idempotent
  @LogAction(module = "M05", value = "到场登记")
  @PostMapping("/{id}/arrive")
  ApiResponse<OrderDetail> arrive(@PathVariable long id, @Valid @RequestBody StepRequest q,
      @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.arrive(id, q, key));
  }

  @Idempotent
  @LogAction(module = "M05", value = "提交处置结果")
  @PostMapping("/{id}/submit")
  ApiResponse<OrderDetail> submit(@PathVariable long id, @Valid @RequestBody SubmitRequest q,
      @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.submit(id, q, key));
  }
}
