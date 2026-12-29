package com.hengyuan.park.common.auth;

import java.util.Set;

/** 当前登录人。每次请求都从数据库取，停用账号、改权限马上生效。 */
public record CurrentUser(long id, String username, String realName, String departmentName, String roleCode,
    String roleName, DataScope dataScope, Set<String> permissions, boolean mustChangePassword, long sessionId) {

  public boolean can(String permission) {
    return permissions.contains(permission);
  }

  /**
   * 数据范围。返回 null 表示能看全部；返回编号表示只能看这个人负责的。
   * 列表、详情、统计、下载、推送都用它，不要各写一套。
   */
  public Long ownerFilter() {
    return dataScope == DataScope.ALL ? null : id;
  }

  /** 单条记录能不能看。看不了按“没找到”返回，不透露它存在。 */
  public boolean canSeeOwnedBy(Long ownerId) {
    Long only = ownerFilter();
    return only == null || only.equals(ownerId);
  }
}
