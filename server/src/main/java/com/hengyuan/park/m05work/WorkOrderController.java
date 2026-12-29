package com.hengyuan.park.m05work;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.file.FileController.FileView;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m05work.Enums.*;
import com.hengyuan.park.m05work.Tables.Order;
import com.hengyuan.park.m05work.Tables.OrderLog;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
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
    public final Status status;
    public final OffsetDateTime createdAt;
    public final OffsetDateTime completedAt;
    public final Long durationMinutes;
    public final Long eventId;
    public final String eventNo;
    public final int version;

    OrderView(Order o) {
      id = o.id;
      orderNo = o.orderNo;
      type = o.type;
      title = o.title;
      deviceName = o.deviceNameSnapshot;
      assetNo = o.assetNoSnapshot;
      location = o.locationSnapshot;
      assigneeName = o.assigneeNameSnapshot;
      status = o.status;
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

  @GetMapping("/mine")
  ApiResponse<PageResult<OrderView>> mine(@RequestParam(required = false) Status status, PageQuery page) {
    return ApiResponse.ok(service.mine(status, page));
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
