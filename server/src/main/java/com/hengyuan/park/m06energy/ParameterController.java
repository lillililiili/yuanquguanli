package com.hengyuan.park.m06energy;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m06energy.EnergyTypes.Scope;
import com.hengyuan.park.m06energy.ParameterService.*;
import com.hengyuan.park.m06energy.Tables.PointRow;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.*;

/** 系统管理里的“能源参数”。 */
@RestController
@RequestMapping("/api/v1/energy")
@RequirePermission(Permission.SYSTEM_MANAGE)
class ParameterController {
  private final ParameterService service;

  ParameterController(ParameterService service) {
    this.service = service;
  }

  @GetMapping("/load-limits")
  ApiResponse<List<LimitView>> limits() {
    return ApiResponse.ok(service.limits());
  }

  @Idempotent
  @LogAction(module = "M06", value = "设置负荷上限")
  @PostMapping("/load-limits")
  ApiResponse<LimitView> addLimit(@Valid @RequestBody LimitRequest q) {
    return ApiResponse.ok(service.addLimit(q));
  }

  @Idempotent
  @LogAction(module = "M06", value = "作废负荷上限")
  @PostMapping("/load-limits/{id}/void")
  ApiResponse<LimitView> voidLimit(@PathVariable long id) {
    return ApiResponse.ok(service.voidLimit(id));
  }

  @GetMapping("/carbon-factors")
  ApiResponse<List<FactorView>> factors() {
    return ApiResponse.ok(service.factors());
  }

  @Idempotent
  @LogAction(module = "M06", value = "设置碳排放因子")
  @PostMapping("/carbon-factors")
  ApiResponse<FactorView> addFactor(@Valid @RequestBody FactorRequest q) {
    return ApiResponse.ok(service.addFactor(q));
  }

  @GetMapping("/carbon-targets")
  ApiResponse<List<TargetView>> targets() {
    return ApiResponse.ok(service.targets());
  }

  @Idempotent
  @LogAction(module = "M06", value = "设置碳排放目标")
  @PostMapping("/carbon-targets")
  ApiResponse<TargetView> setTarget(@Valid @RequestBody TargetRequest q) {
    return ApiResponse.ok(service.setTarget(q));
  }

  @GetMapping("/meters")
  ApiResponse<PageResult<MeterView>> meters(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) Scope scope, PageQuery page) {
    return ApiResponse.ok(service.meters(keyword, scope, page));
  }

  /** 登记电表时选测点用，最多 50 个，靠关键字缩小。 */
  @GetMapping("/meter-points")
  ApiResponse<List<PointRow>> points(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) Long meterId) {
    return ApiResponse.ok(service.points(keyword, meterId));
  }

  @Idempotent
  @LogAction(module = "M06", value = "新增电表")
  @PostMapping("/meters")
  ApiResponse<MeterView> addMeter(@Valid @RequestBody MeterRequest q) {
    return ApiResponse.ok(service.saveMeter(null, q));
  }

  @LogAction(module = "M06", value = "修改电表")
  @PutMapping("/meters/{id}")
  ApiResponse<MeterView> saveMeter(@PathVariable long id, @Valid @RequestBody MeterRequest q) {
    return ApiResponse.ok(service.saveMeter(id, q));
  }

  @LogAction(module = "M06", value = "删除电表")
  @DeleteMapping("/meters/{id}")
  ApiResponse<Void> deleteMeter(@PathVariable long id) {
    service.deleteMeter(id);
    return ApiResponse.ok();
  }
}
