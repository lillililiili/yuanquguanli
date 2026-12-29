package com.hengyuan.park.m01system;

import com.hengyuan.park.common.ParkProperties;
import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.PublicApi;
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.common.log.LogTarget;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Duration;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth")
class AuthController {
  private final SessionService service;
  private final ParkProperties props;

  AuthController(SessionService service, ParkProperties props) {
    this.service = service;
    this.props = props;
  }

  record LoginRequest(@NotBlank(message = "请输入账号") @Size(max = 40, message = "账号太长") String username,
      @NotBlank(message = "请输入密码") @Size(max = 128, message = "密码太长") String password, Boolean remember) {}

  record PasswordRequest(@NotBlank(message = "请输入原密码") @Size(max = 128, message = "密码太长") String oldPassword,
      @NotBlank(message = "请输入新密码") @Size(max = 128, message = "密码太长") String newPassword) {}

  record UserView(Long id, String username, String realName, String departmentName, String roleCode, String roleName,
      boolean mustChangePassword) {}

  record MeView(UserView user, List<String> permissions, String csrfToken) {
    static MeView of(CurrentUser u, String token) {
      return new MeView(new UserView(u.id(), u.username(), u.realName(), u.departmentName(), u.roleCode(), u.roleName(),
          u.mustChangePassword()), u.permissions().stream().sorted().toList(), Tokens.csrf(token));
    }
  }

  @PublicApi
  @LogAction(module = "M01", value = "登录")
  @PostMapping("/login")
  ApiResponse<MeView> login(@Valid @RequestBody LoginRequest q, HttpServletRequest req, HttpServletResponse res) {
    LogTarget.set("账号", q.username().strip(), null);
    boolean remember = Boolean.TRUE.equals(q.remember());
    SessionService.Login l = service.login(q.username(), q.password(), remember, req.getRemoteAddr(),
        req.getHeader(HttpHeaders.USER_AGENT));
    setCookie(res, l.token(), remember ? l.ttl() : Duration.ofSeconds(-1));
    return ApiResponse.ok(MeView.of(l.user(), l.token()));
  }

  @LoginOnly(beforePasswordChange = true)
  @LogAction(module = "M01", value = "退出登录")
  @PostMapping("/logout")
  ApiResponse<Void> logout(HttpServletResponse res) {
    service.logout(Auth.user());
    setCookie(res, "", Duration.ZERO);
    return ApiResponse.ok();
  }

  @LoginOnly(beforePasswordChange = true)
  @GetMapping("/me")
  ApiResponse<MeView> me(HttpServletRequest req) {
    return ApiResponse.ok(MeView.of(Auth.user(), Tokens.fromCookie(req)));
  }

  @LoginOnly(beforePasswordChange = true)
  @LogAction(module = "M01", value = "修改密码")
  @PutMapping("/password")
  ApiResponse<Void> password(@Valid @RequestBody PasswordRequest q) {
    service.changePassword(Auth.user(), q.oldPassword(), q.newPassword());
    return ApiResponse.ok();
  }

  private void setCookie(HttpServletResponse res, String value, Duration maxAge) {
    res.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(Tokens.COOKIE, value).httpOnly(true)
        .secure(props.cookieSecure()).sameSite("Lax").path("/").maxAge(maxAge).build().toString());
  }
}
