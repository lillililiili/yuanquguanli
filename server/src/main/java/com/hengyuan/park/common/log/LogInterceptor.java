package com.hengyuan.park.common.log;

import com.hengyuan.park.common.api.TraceIdFilter;
import com.hengyuan.park.common.auth.Auth;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

@Component
public class LogInterceptor implements HandlerInterceptor {
  private static final Logger log = LoggerFactory.getLogger(LogInterceptor.class);
  private final OperationLogger logger;

  LogInterceptor(OperationLogger logger) {
    this.logger = logger;
  }

  @Override
  public void afterCompletion(HttpServletRequest req, HttpServletResponse res, Object handler, Exception ex) {
    if (!(handler instanceof HandlerMethod h)) return;
    LogAction a = h.getMethodAnnotation(LogAction.class);
    if (a == null) return;
    LogTarget.Value t = (LogTarget.Value) req.getAttribute(LogTarget.KEY);
    try {
      logger.write(new OperationLogger.Entry(Auth.userOrNull(), null, a.module(), a.value(),
          t == null ? null : t.type(), t == null ? null : t.no(), t == null ? null : t.detail(),
          req.getRemoteAddr(), ex == null && res.getStatus() < 400, TraceIdFilter.current()));
    } catch (RuntimeException e) {
      log.error("操作日志没写进去：{} {}", a.module(), a.value(), e);
    }
  }
}
