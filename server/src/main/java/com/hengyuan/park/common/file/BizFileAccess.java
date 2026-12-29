package com.hengyuan.park.common.file;

import com.hengyuan.park.common.auth.CurrentUser;

/** 附件能不能看，跟着所属单据走。哪个模块的单据能挂附件，就由哪个模块实现一个。 */
public interface BizFileAccess {
  /** event / work_order / camera_snapshot / report */
  String bizType();

  boolean canRead(long bizId, CurrentUser user);

  /** 同一张单据上的附件，有的人只能看其中几个时改写它。 */
  default boolean canRead(long bizId, long fileId, CurrentUser user) {
    return canRead(bizId, user);
  }
}
