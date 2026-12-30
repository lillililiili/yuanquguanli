package com.hengyuan.park.m05work;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import org.springframework.web.bind.annotation.*;

/** 保养计划，到期自动生成工单。 */
@RestController
@RequestMapping("/api/v1/maintenance-plans")
@RequirePermission(Permission.OPS_VIEW)
class MaintenanceController {
  private final MaintenanceService service;

  MaintenanceController(MaintenanceService service) {
    this.service = service;
  }

  record PlanView(Long id, String name, Long deviceId, String deviceName, String assetNo, String content, int cycleDays,
      LocalDate nextDueOn, Long defaultAssigneeId, String defaultAssigneeName, boolean enabled,
      /** 保存时到期了、马上派出的工单号。只在保存后返回。 */ String dispatchedOrderNo) {}

  record SaveRequest(@NotBlank(message = "请填计划名称") @Size(max = 80, message = "名称最多 80 个字") String name,
      @NotNull(message = "请选设备") Long deviceId,
      @NotBlank(message = "请填保养内容") @Size(max = 500, message = "内容最多 500 个字") String content,
      @NotNull(message = "请填周期") @Min(value = 1, message = "周期至少 1 天") @Max(value = 3650, message = "周期最长 3650 天") Integer cycleDays,
      @NotNull(message = "请选下次日期") LocalDate nextDueOn, @NotNull(message = "请选负责人") Long defaultAssigneeId,
      @NotNull(message = "请选是否启用") Boolean enabled) {}

  @GetMapping
  ApiResponse<PageResult<PlanView>> list(@RequestParam(required = false) String keyword, PageQuery page) {
    return ApiResponse.ok(service.list(keyword, page));
  }

  @Idempotent
  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M05", value = "新增保养计划")
  @PostMapping
  ApiResponse<PlanView> create(@Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(null, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M05", value = "修改保养计划")
  @PutMapping("/{id}")
  ApiResponse<PlanView> update(@PathVariable long id, @Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(id, q));
  }

  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M05", value = "删除保养计划")
  @DeleteMapping("/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    service.delete(id);
    return ApiResponse.ok();
  }
}
