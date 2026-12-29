package com.hengyuan.park.m01system;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.log.OperationLogger;
import com.hengyuan.park.m01system.Entities.OperationLog;
import com.hengyuan.park.m01system.Entities.OperationLogMapper;
import org.springframework.stereotype.Component;

@Component
class OperationLogWriter implements OperationLogger {
  private final OperationLogMapper mapper;

  OperationLogWriter(OperationLogMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public void write(Entry e) {
    OperationLog l = new OperationLog();
    CurrentUser u = e.user();
    if (u != null) {
      l.userId = u.id();
      l.usernameSnapshot = u.username();
      l.realNameSnapshot = u.realName();
      l.roleNameSnapshot = u.roleName();
    }
    l.module = e.module();
    l.action = e.action();
    l.targetType = e.targetType();
    l.targetNo = cut(e.targetNo(), 64);
    l.detail = cut(e.detail(), 500);
    l.clientIp = e.clientIp();
    l.succeeded = e.succeeded();
    l.traceId = e.traceId();
    mapper.insert(l);
  }

  private static String cut(String s, int max) {
    return s == null || s.length() <= max ? s : s.substring(0, max);
  }
}
