package com.hengyuan.park.m04event;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m04event.Enums.Status;
import com.hengyuan.park.m04event.Views.*;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.springframework.http.ContentDisposition;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/events")
@RequirePermission(Permission.EVENT_VIEW)
class EventController {
  private final EventService service;
  private final EventPackage packages;

  EventController(EventService service, EventPackage packages) {
    this.service = service;
    this.packages = packages;
  }

  @GetMapping
  ApiResponse<PageResult<EventView>> list(EventFilter f, PageQuery page) {
    return ApiResponse.ok(service.list(f, page));
  }

  @GetMapping("/counts")
  ApiResponse<Counts> counts(EventFilter f) {
    return ApiResponse.ok(service.counts(f));
  }

  @RequirePermission({Permission.EVENT_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M04", value = "导出事件")
  @GetMapping("/export")
  void export(EventFilter f, @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    ExcelExporter.write(res, "事件", List.of(
        new Column<>("事件编号", 20, e -> e.eventNo),
        new Column<>("名称", 32, e -> e.title),
        new Column<>("类别", 10, e -> e.category),
        new Column<>("等级", 10, e -> e.level),
        new Column<>("状态", 12, e -> e.status),
        new Column<>("位置", 28, EventView::place),
        new Column<>("设备", 24, e -> e.deviceName),
        new Column<>("怎么发现的", 14, e -> e.source),
        new Column<>("触发值", 12, e -> e.triggerValue),
        new Column<>("阈值", 12, e -> e.threshold),
        new Column<>("单位", 8, e -> e.unit),
        new Column<>("发现时间", 22, e -> e.occurredAt),
        new Column<>("负责人", 12, e -> e.assigneeName),
        new Column<>("归档时间", 22, e -> e.archivedAt),
        new Column<EventView>("归档方式", 12, e -> e.closeType)),
        p -> service.list(f, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  /** 处置记录和现场照片打成一个包。先在临时文件里打好再发，中途出错也能报中文原因。 */
  @RequirePermission({Permission.EVENT_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M04", value = "下载事件归档包")
  @GetMapping("/{id}/package")
  void download(@PathVariable long id, HttpServletResponse res) throws IOException {
    EventDetail e = service.detail(id);
    LogTarget.set("事件", e.eventNo, e.title);
    if (e.status != Status.ARCHIVED) throw new BizException(ErrorCode.WRONG_STATUS, "归档后才能下载归档包");
    Path zip = Files.createTempFile("event-", ".zip");
    try {
      packages.write(e, zip);
      res.setContentType("application/zip");
      res.setContentLengthLong(Files.size(zip));
      res.setHeader("Content-Disposition", ContentDisposition.attachment()
          .filename(e.eventNo + " 归档包.zip", StandardCharsets.UTF_8).build().toString());
      Files.copy(zip, res.getOutputStream());
    } finally {
      Files.deleteIfExists(zip);
    }
  }

  /** 通知谁、派给谁，从这里选。 */
  @RequirePermission(Permission.EVENT_DISPATCH)
  @GetMapping("/people")
  ApiResponse<List<Person>> people() {
    return ApiResponse.ok(service.people());
  }

  @GetMapping("/{id}")
  ApiResponse<EventDetail> detail(@PathVariable long id) {
    return ApiResponse.ok(service.detail(id));
  }

  @Idempotent
  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "登记事件")
  @PostMapping
  ApiResponse<EventDetail> create(@Valid @RequestBody CreateRequest q, @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.create(q, key));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "研判事件")
  @PostMapping("/{id}/analysis")
  ApiResponse<EventDetail> analyze(@PathVariable long id, @Valid @RequestBody AnalysisRequest q) {
    return ApiResponse.ok(service.analyze(id, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "发事件通知")
  @PostMapping("/{id}/notify")
  ApiResponse<EventDetail> notify(@PathVariable long id, @Valid @RequestBody NotifyRequest q) {
    return ApiResponse.ok(service.notify(id, q));
  }

  @Idempotent
  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "派单")
  @PostMapping("/{id}/dispatch")
  ApiResponse<EventDetail> dispatch(@PathVariable long id, @Valid @RequestBody DispatchRequest q) {
    return ApiResponse.ok(service.dispatch(id, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "复核事件")
  @PostMapping("/{id}/review")
  ApiResponse<EventDetail> review(@PathVariable long id, @Valid @RequestBody ReviewRequest q) {
    return ApiResponse.ok(service.review(id, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "归档事件")
  @PostMapping("/{id}/archive")
  ApiResponse<EventDetail> archive(@PathVariable long id, @Valid @RequestBody ArchiveRequest q) {
    return ApiResponse.ok(service.archive(id, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M04", value = "误报归档")
  @PostMapping("/{id}/false-alarm")
  ApiResponse<EventDetail> falseAlarm(@PathVariable long id, @Valid @RequestBody FalseAlarmRequest q) {
    return ApiResponse.ok(service.falseAlarm(id, q));
  }
}
