package com.hengyuan.park.common.auth;

/** 退出登录、停用账号、改密码后发出，推送连接收到后断开。sessionId 为空表示这个人的全部会话。 */
public record SessionRevoked(long userId, Long sessionId) {
  public boolean matches(CurrentUser u) {
    return u.id() == userId && (sessionId == null || sessionId == u.sessionId());
  }
}
