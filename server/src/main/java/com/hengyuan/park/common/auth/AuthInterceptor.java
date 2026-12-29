package com.hengyuan.park.common.auth;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.lang.annotation.Annotation;
import java.util.Arrays;
import java.util.Set;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

/** 每个接口进来先查：登录了没有、是不是本站发的、有没有权限。 */
@Component
public class AuthInterceptor implements HandlerInterceptor {
  private static final Set<String> READ_ONLY = Set.of("GET", "HEAD", "OPTIONS");
  private final SessionStore sessions;

  AuthInterceptor(SessionStore sessions) {
    this.sessions = sessions;
  }

  @Override
  public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
    Auth.clear();
    if (!(handler instanceof HandlerMethod h)) return true;
    if (rule(h, PublicApi.class) != null) return true;

    String token = Tokens.fromCookie(req);
    CurrentUser user = token == null ? null : sessions.find(token).orElse(null);
    if (user == null) throw new BizException(ErrorCode.NOT_LOGGED_IN);
    Auth.set(user);

    if (!READ_ONLY.contains(req.getMethod()) && !Tokens.csrfMatches(token, req.getHeader("X-CSRF-Token"))) {
      throw new BizException(ErrorCode.FORBIDDEN, "页面已过期，请刷新后再试");
    }
    LoginOnly loginOnly = rule(h, LoginOnly.class);
    if (user.mustChangePassword() && (loginOnly == null || !loginOnly.beforePasswordChange())) {
      throw new BizException(ErrorCode.MUST_CHANGE_PASSWORD);
    }
    if (loginOnly != null) return true;
    RequirePermission need = rule(h, RequirePermission.class);
    if (need == null) throw new IllegalStateException("接口没写权限：" + h);
    boolean ok = need.any() ? Arrays.stream(need.value()).anyMatch(user::can)
        : Arrays.stream(need.value()).allMatch(user::can);
    if (!ok) throw new BizException(ErrorCode.FORBIDDEN);
    return true;
  }

  /** 方法上写了就用方法的，没写再看类上的。方法上写了任何一种，类上的都不再算。 */
  static <A extends Annotation> A rule(HandlerMethod h, Class<A> type) {
    A a = AnnotatedElementUtils.findMergedAnnotation(h.getMethod(), type);
    if (a != null) return a;
    for (Class<? extends Annotation> other : Set.of(PublicApi.class, LoginOnly.class, RequirePermission.class)) {
      if (AnnotatedElementUtils.hasAnnotation(h.getMethod(), other)) return null;
    }
    return AnnotatedElementUtils.findMergedAnnotation(h.getBeanType(), type);
  }

  static boolean hasRule(HandlerMethod h) {
    return rule(h, PublicApi.class) != null || rule(h, LoginOnly.class) != null
        || rule(h, RequirePermission.class) != null;
  }
}
