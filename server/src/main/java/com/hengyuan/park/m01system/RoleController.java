package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.DataScope;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.log.LogAction;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springframework.web.bind.annotation.*;

/** 角色和它有哪些权限。角色固定 7 个，不增不删。 */
@RestController
@RequestMapping("/api/v1/roles")
@RequirePermission(Permission.SYSTEM_MANAGE)
class RoleController {
  private final RoleService service;

  RoleController(RoleService service) {
    this.service = service;
  }

  record RoleView(String code, String name, DataScope dataScope, int userCount, boolean editable, List<String> permissions) {}

  record PermissionOption(String code, String name) {}

  /** oldPermissions 是打开页面时的权限，和现在的不一样说明别人刚改过。 */
  record PermissionsRequest(@NotNull(message = "请选择权限") List<String> permissions, List<String> oldPermissions) {}

  /** 只有 7 个，不分页。 */
  @GetMapping
  ApiResponse<List<RoleView>> list() {
    return ApiResponse.ok(service.list());
  }

  @GetMapping("/permission-options")
  ApiResponse<List<PermissionOption>> permissionOptions() {
    return ApiResponse.ok(RoleService.PERMISSION_NAMES.entrySet().stream()
        .map(e -> new PermissionOption(e.getKey(), e.getValue())).toList());
  }

  @LogAction(module = "M01", value = "修改角色权限")
  @PutMapping("/{code}/permissions")
  ApiResponse<RoleView> savePermissions(@PathVariable String code, @Valid @RequestBody PermissionsRequest q) {
    return ApiResponse.ok(service.savePermissions(code, q));
  }
}
