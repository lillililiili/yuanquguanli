package com.hengyuan.park.common.auth;

import java.util.Optional;

/** 按登录凭证找人。由 M01 实现，底座不直接读用户表。 */
public interface SessionStore {
  Optional<CurrentUser> find(String token);
}
