package com.hengyuan.park.common.contract;

import java.util.List;

/** 查人。M01 提供。 */
public interface UserDirectory {
  record UserBrief(Long id, String realName, String departmentName, String roleCode) {}

  /** 查不到返回 null。停用的、删掉的也能查到，旧单据要用。 */
  UserBrief find(long id);

  /** 有某项权限、账号启用的人，按姓名排。 */
  List<UserBrief> withPermission(String permission);
}
