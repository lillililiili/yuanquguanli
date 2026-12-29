package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.log.LogAction;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/settings")
@RequirePermission(Permission.SYSTEM_MANAGE)
class SettingsController {
  private final SettingsService service;

  SettingsController(SettingsService service) {
    this.service = service;
  }

  /** notifyReceivers：事件等级码 -> 用户 id。id 用字符串，和别的接口一样。 */
  record Settings(
      @NotBlank(message = "请输入园区名称") @Size(max = 30, message = "名称最多 30 个字") String parkName,
      @NotNull(message = "请输入小时数") @Min(value = 1, message = "最少 1 小时") @Max(value = 24, message = "最多 24 小时") Integer sessionHours,
      @NotNull(message = "请选择通知方式") List<String> notifyChannels,
      @NotNull(message = "请选择通知对象") Map<String, List<String>> notifyReceivers) {}

  record BasicView(String parkName) {}

  @GetMapping
  ApiResponse<Settings> get() {
    return ApiResponse.ok(service.get());
  }

  /** 每个登录的人都能取，页面上显示园区名称用。 */
  @LoginOnly
  @GetMapping("/basic")
  ApiResponse<BasicView> basic() {
    return ApiResponse.ok(new BasicView(service.parkName()));
  }

  @LogAction(module = "M01", value = "修改系统设置")
  @PutMapping
  ApiResponse<Settings> save(@Valid @RequestBody Settings q) {
    return ApiResponse.ok(service.save(q, Auth.user()));
  }
}
