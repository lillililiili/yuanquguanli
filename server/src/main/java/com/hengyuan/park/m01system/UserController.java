package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.log.LogAction;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/users")
@RequirePermission(Permission.SYSTEM_MANAGE)
class UserController {
  private final UserService service;

  UserController(UserService service) {
    this.service = service;
  }

  record UserView(Long id, String username, String realName, String phoneMasked, Long departmentId, String departmentName,
      String roleCode, String roleName, UserStatus status, OffsetDateTime lastLoginAt,
      /** 输错密码太多被锁到几点，没锁是 null。 */ OffsetDateTime lockedUntil) {}

  /** 初始密码只在这里出现一次，库里只有哈希。 */
  record CreatedView(UserView user, String initialPassword) {}

  record PasswordView(String initialPassword) {}

  record Option(Long id, String realName, String departmentName) {}

  record Filter(String keyword, Long departmentId, String roleCode, UserStatus status) {}

  /** phone：不传表示不改，传空字符串表示清掉。 */
  record SaveRequest(
      @NotBlank(message = "请输入账号") @Pattern(regexp = "\\s*|[A-Za-z][A-Za-z0-9_.-]{2,39}",
          message = "账号要 3 到 40 位，字母开头，只能用字母、数字和 _ . -") String username,
      @NotBlank(message = "请输入姓名") @Size(max = 40, message = "姓名最多 40 个字") String realName,
      @Pattern(regexp = "|1[3-9]\\d{9}", message = "手机号要 11 位数字") String phone,
      Long departmentId, @NotBlank(message = "请选择角色") String roleCode) {}

  record StatusRequest(@NotNull(message = "请选择状态") UserStatus status) {}

  @GetMapping
  ApiResponse<PageResult<UserView>> list(Filter f, PageQuery page) {
    return ApiResponse.ok(service.list(f, page));
  }

  @RequirePermission({Permission.SYSTEM_MANAGE, Permission.DATA_EXPORT})
  @LogAction(module = "M01", value = "导出用户")
  @GetMapping("/export")
  void export(Filter f, @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    ExcelExporter.write(res, "用户", List.of(
        new Column<>("账号", 18, UserView::username),
        new Column<>("姓名", 14, UserView::realName),
        new Column<>("部门", 20, UserView::departmentName),
        new Column<>("角色", 14, UserView::roleName),
        new Column<>("手机", 16, UserView::phoneMasked),
        new Column<>("最近登录", 22, UserView::lastLoginAt),
        new Column<>("状态", 10, u -> u.lockedUntil() == null ? u.status().text() : "已锁定")),
        p -> service.list(f, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  /** 选人下拉框，只有启用的账号，不分页。 */
  @LoginOnly
  @GetMapping("/options")
  ApiResponse<List<Option>> options(@RequestParam(required = false) String permission,
      @RequestParam(required = false) String keyword) {
    return ApiResponse.ok(service.options(permission, keyword));
  }

  /** 不用 @Idempotent：它会把返回内容连同初始密码存进 Redis。账号不能重名，重复提交也只会建一个。 */
  @LogAction(module = "M01", value = "新增用户")
  @PostMapping
  ApiResponse<CreatedView> create(@Valid @RequestBody SaveRequest q) {
    InitialPassword p = service.newPassword();
    return ApiResponse.ok(new CreatedView(service.create(q, p.hash(), Auth.user()), p.plain()));
  }

  record InitialPassword(String plain, String hash) {}

  @LogAction(module = "M01", value = "修改用户")
  @PutMapping("/{id}")
  ApiResponse<UserView> update(@PathVariable long id, @Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.update(id, q, Auth.user()));
  }

  @LogAction(module = "M01", value = "启停用户")
  @PutMapping("/{id}/status")
  ApiResponse<UserView> status(@PathVariable long id, @Valid @RequestBody StatusRequest q) {
    return ApiResponse.ok(service.setStatus(id, q.status(), Auth.user()));
  }

  @LogAction(module = "M01", value = "解锁账号")
  @PostMapping("/{id}/unlock")
  ApiResponse<UserView> unlock(@PathVariable long id) {
    return ApiResponse.ok(service.unlock(id, Auth.user()));
  }

  @LogAction(module = "M01", value = "重置密码")
  @PostMapping("/{id}/reset-password")
  ApiResponse<PasswordView> resetPassword(@PathVariable long id) {
    InitialPassword p = service.newPassword();
    service.resetPassword(id, p.hash(), Auth.user());
    return ApiResponse.ok(new PasswordView(p.plain()));
  }
}
