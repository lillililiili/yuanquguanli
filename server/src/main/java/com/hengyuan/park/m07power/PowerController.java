package com.hengyuan.park.m07power;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m07power.PowerTypes.PlanStatus;
import com.hengyuan.park.m07power.StoragePlanService.CreateRequest;
import com.hengyuan.park.m07power.StoragePlanService.PlanView;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.web.bind.annotation.*;

/** 供配电。只看不控：没有开关操作接口，只有充放电计划能下发。 */
@RestController
@RequestMapping("/api/v1/power")
@RequirePermission(Permission.POWER_VIEW)
class PowerController {
  private final PowerService power;
  private final StoragePlanService plans;

  PowerController(PowerService power, StoragePlanService plans) {
    this.power = power;
    this.plans = plans;
  }

  record ReasonRequest(@Size(max = 200, message = "最多 200 个字") String reason) {}

  @RequirePermission(value = {Permission.POWER_VIEW, Permission.ENERGY_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/summary")
  ApiResponse<PowerService.Summary> summary() {
    return ApiResponse.ok(power.summary());
  }

  @GetMapping("/topology")
  ApiResponse<PowerService.Topology> topology() {
    return ApiResponse.ok(power.topology());
  }

  @GetMapping("/realtime")
  ApiResponse<PowerService.Items<PowerService.Realtime>> realtime() {
    return ApiResponse.ok(power.realtime());
  }

  @GetMapping("/curve")
  ApiResponse<PowerService.Curve> curve(@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
    return ApiResponse.ok(power.curve(date));
  }

  @GetMapping("/transformers/{nodeId}/hourly")
  ApiResponse<PowerService.Hours> transformerHours(@PathVariable long nodeId,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE_TIME) OffsetDateTime startAt,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE_TIME) OffsetDateTime endAt) {
    return ApiResponse.ok(power.transformerHours(nodeId, startAt, endAt));
  }

  @GetMapping("/quality")
  ApiResponse<PowerService.Quality> quality(@RequestParam(required = false) Long nodeId,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE_TIME) OffsetDateTime startAt,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE_TIME) OffsetDateTime endAt) {
    return ApiResponse.ok(power.quality(nodeId, startAt, endAt));
  }

  @GetMapping("/storage-plans")
  ApiResponse<PageResult<PlanView>> plans(@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date,
      @RequestParam(required = false) PlanStatus status, PageQuery page) {
    return ApiResponse.ok(plans.list(date, status, page));
  }

  @Idempotent
  @RequirePermission({Permission.POWER_VIEW, Permission.DEVICE_CONTROL})
  @LogAction(module = "M07", value = "新建充放电计划")
  @PostMapping("/storage-plans")
  ApiResponse<PlanView> create(@Valid @RequestBody CreateRequest q, @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(plans.create(q, key));
  }

  @Idempotent
  @RequirePermission({Permission.POWER_VIEW, Permission.DEVICE_CONTROL})
  @LogAction(module = "M07", value = "下发充放电计划")
  @PostMapping("/storage-plans/{id}/confirm")
  ApiResponse<PlanView> confirm(@PathVariable long id, @Valid @RequestBody ReasonRequest q) {
    return ApiResponse.ok(plans.confirm(id, q.reason()));
  }

  @Idempotent
  @RequirePermission({Permission.POWER_VIEW, Permission.DEVICE_CONTROL})
  @LogAction(module = "M07", value = "取消充放电计划")
  @PostMapping("/storage-plans/{id}/cancel")
  ApiResponse<PlanView> cancel(@PathVariable long id, @Valid @RequestBody ReasonRequest q) {
    return ApiResponse.ok(plans.cancel(id, q.reason()));
  }
}
