package com.hengyuan.park.common.contract;

import com.hengyuan.park.common.auth.CurrentUser;

/** 某个人能不能看某个事件。M04 提供，给挂在事件上的东西判断权限用。 */
public interface EventAccess {
  boolean canRead(long eventId, CurrentUser user);
}
