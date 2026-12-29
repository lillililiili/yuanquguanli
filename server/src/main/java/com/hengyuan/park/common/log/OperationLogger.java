package com.hengyuan.park.common.log;

import com.hengyuan.park.common.auth.CurrentUser;

/** 写操作日志。由 M01 实现。 */
public interface OperationLogger {
  record Entry(CurrentUser user, String username, String module, String action, String targetType, String targetNo,
      String detail, String clientIp, boolean succeeded, String traceId) {}

  void write(Entry e);
}
