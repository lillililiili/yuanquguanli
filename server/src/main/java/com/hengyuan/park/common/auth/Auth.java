package com.hengyuan.park.common.auth;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;

/** 取当前登录人。 */
public final class Auth {
  private static final ThreadLocal<CurrentUser> USER = new ThreadLocal<>();

  private Auth() {}

  static void set(CurrentUser u) {
    USER.set(u);
  }

  public static void clear() {
    USER.remove();
  }

  public static CurrentUser user() {
    CurrentUser u = USER.get();
    if (u == null) throw new BizException(ErrorCode.NOT_LOGGED_IN);
    return u;
  }

  public static CurrentUser userOrNull() {
    return USER.get();
  }
}
