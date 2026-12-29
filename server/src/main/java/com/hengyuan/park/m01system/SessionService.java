package com.hengyuan.park.m01system;

import com.hengyuan.park.common.ParkProperties;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.SessionRevoked;
import com.hengyuan.park.common.auth.SessionStore;
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m01system.Entities.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 登录、退出、改密码、按凭证找人。 */
@Service
class SessionService implements SessionStore {
  private final UserMapper users;
  private final RoleMapper roles;
  private final UserSessionMapper sessions;
  private final ParkProperties props;
  private final SettingsService settings;
  private final ApplicationEventPublisher events;
  private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
  /** 账号不存在时也比对一次，免得从响应快慢看出账号在不在。 */
  private final String dummyHash = encoder.encode(Tokens.random(16));

  SessionService(UserMapper users, RoleMapper roles, UserSessionMapper sessions, ParkProperties props,
      SettingsService settings, ApplicationEventPublisher events) {
    this.users = users;
    this.roles = roles;
    this.sessions = sessions;
    this.props = props;
    this.settings = settings;
    this.events = events;
  }

  record Login(String token, Duration ttl, CurrentUser user) {}

  String hash(String password) {
    return encoder.encode(password);
  }

  Login login(String username, String password, boolean remember, String ip, String userAgent) {
    User u = users.byUsername(username.strip());
    if (u == null) {
      encoder.matches(password, dummyHash);
      throw new BizException(ErrorCode.WRONG_PASSWORD);
    }
    OffsetDateTime now = OffsetDateTime.now();
    if (u.lockedUntil != null && u.lockedUntil.isAfter(now)) throw locked(u.lockedUntil);
    if (!encoder.matches(password, u.passwordHash)) {
      OffsetDateTime until = now.plus(props.loginLockTime());
      users.recordFailure(u.id, props.loginMaxFailures(), until);
      User after = users.selectById(u.id);
      if (after != null && after.lockedUntil != null && after.lockedUntil.isAfter(now)) throw locked(after.lockedUntil);
      throw new BizException(ErrorCode.WRONG_PASSWORD);
    }
    // 密码对了才说停用，免得别人拿来试哪些账号存在
    if (!"ENABLED".equals(u.status)) throw new BizException(ErrorCode.WRONG_PASSWORD, "账号已停用，请联系管理员");

    User ok = new User();
    ok.id = u.id;
    ok.failedCount = 0;
    ok.lastLoginAt = now;
    users.updateById(ok);

    String token = Tokens.random(32);
    Duration ttl = remember ? props.rememberTtl() : settings.sessionTtl();
    UserSession s = new UserSession();
    s.userId = u.id;
    s.tokenHash = Tokens.sha256(token);
    s.clientIp = ip;
    s.userAgent = userAgent == null || userAgent.length() <= 300 ? userAgent : userAgent.substring(0, 300);
    s.expiresAt = now.plus(ttl);
    sessions.insert(s);
    return new Login(token, ttl, find(token).orElseThrow(() -> new BizException(ErrorCode.NOT_LOGGED_IN)));
  }

  private static BizException locked(OffsetDateTime until) {
    return new BizException(ErrorCode.ACCOUNT_LOCKED, "输错次数太多，账号已锁定，请在 "
        + until.atZoneSameInstant(JsonConfig.BEIJING).toLocalTime().withNano(0) + " 后再试", Map.of("lockedUntil", until));
  }

  @Override
  public Optional<CurrentUser> find(String token) {
    UserSessionMapper.Row r = sessions.findValid(Tokens.sha256(token));
    if (r == null) return Optional.empty();
    return Optional.of(new CurrentUser(r.userId(), r.username(), r.realName(), r.departmentName(), r.roleCode(),
        r.roleName(), r.dataScope(), Set.copyOf(roles.permissions(r.roleId())), r.mustChangePassword(), r.sessionId()));
  }

  void logout(CurrentUser u) {
    UserSession s = new UserSession();
    s.id = u.sessionId();
    s.revokedAt = OffsetDateTime.now();
    sessions.updateById(s);
    events.publishEvent(new SessionRevoked(u.id(), u.sessionId()));
  }

  /** 改完密码，这个人在别处的登录全部失效，当前这个保留。 */
  @Transactional
  void changePassword(CurrentUser u, String oldPassword, String newPassword) {
    User db = users.selectById(u.id());
    if (!encoder.matches(oldPassword, db.passwordHash)) throw BizException.field("oldPassword", "原密码不对");
    checkStrength(newPassword);
    if (encoder.matches(newPassword, db.passwordHash)) throw BizException.field("newPassword", "新密码不能和原密码一样");
    User x = new User();
    x.id = u.id();
    x.passwordHash = hash(newPassword);
    x.mustChangePassword = false;
    users.updateById(x);
    sessions.revokeAll(u.id(), u.sessionId());
    events.publishEvent(new SessionRevoked(u.id(), null));
  }

  static void checkStrength(String p) {
    if (p.length() < 10 || p.getBytes(StandardCharsets.UTF_8).length > 72
        || !p.matches("(?s).*[A-Za-z].*") || !p.matches("(?s).*\\d.*")) {
      throw BizException.field("newPassword", "密码要 10 到 72 位，同时有字母和数字");
    }
  }
}
