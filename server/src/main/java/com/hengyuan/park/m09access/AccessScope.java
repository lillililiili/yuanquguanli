package com.hengyuan.park.m09access;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.DataScope;
import java.time.LocalDate;
import java.time.OffsetDateTime;

import static com.hengyuan.park.common.json.JsonConfig.BEIJING;

/**
 * 通行的数据范围，列表、详情、统计、导出、推送都用它。
 * 安保人员的“本人负责”只管事件和工单，通行看全园区；其他“本人负责”的角色只看来访自己的（CONTEXT.md 第 2 节）。
 */
final class AccessScope {
  private AccessScope() {}

  /** 返回 null 表示看全园区；返回编号表示只看受访人是他的。 */
  static Long hostOnly(CurrentUser u) {
    return u.dataScope() == DataScope.ALL || "SECURITY_GUARD".equals(u.roleCode()) ? null : u.id();
  }

  static Long hostOnly() {
    return hostOnly(Auth.user());
  }

  static boolean canSee(CurrentUser u, Long hostUserId) {
    Long only = hostOnly(u);
    return only == null || only.equals(hostUserId);
  }

  static void requireWholePark() {
    if (hostOnly() != null) throw new BizException(ErrorCode.FORBIDDEN, "只能看来访自己的预约和通行记录");
  }

  static LocalDate today() {
    return LocalDate.now(BEIJING);
  }

  static OffsetDateTime startOf(LocalDate d) {
    return d.atStartOfDay(BEIJING).toOffsetDateTime();
  }

  static LocalDate dateOf(OffsetDateTime t) {
    return t.atZoneSameInstant(BEIJING).toLocalDate();
  }
}
