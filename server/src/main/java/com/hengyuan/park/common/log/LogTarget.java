package com.hengyuan.park.common.log;

import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;

/** 告诉操作日志：这次动的是哪条记录。例 LogTarget.set("部门", "运维中心", null)。不要写密码。 */
public final class LogTarget {
  static final String KEY = LogTarget.class.getName();

  record Value(String type, String no, String detail) {}

  private LogTarget() {}

  public static void set(String type, String no, String detail) {
    RequestAttributes a = RequestContextHolder.getRequestAttributes();
    if (a != null) a.setAttribute(KEY, new Value(type, no, detail), RequestAttributes.SCOPE_REQUEST);
  }
}
