package com.hengyuan.park.m04event;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m04event.Views.*;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/events")
@RequirePermission(Permission.EVENT_VIEW)
class EventController {
  private final EventService service;

  EventController(EventService service) {
    this.service = service;
  }

  @GetMapping
  ApiResponse<PageResult<EventView>> list(EventFilter f, PageQuery page) {
    return ApiResponse.ok(service.list(f, page));
  }

  @GetMapping("/counts")
  ApiResponse<Counts> counts(EventFilter f) {
    return ApiResponse.ok(service.counts(f));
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
