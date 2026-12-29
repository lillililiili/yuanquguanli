package com.hengyuan.park.m05work;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.file.BizFileAccess;
import com.hengyuan.park.m05work.Tables.Order;
import com.hengyuan.park.m05work.Tables.OrderMapper;
import org.springframework.stereotype.Component;

/** 谁能看工单，谁就能看工单上的照片。 */
@Component
class OrderAccess implements BizFileAccess {
  static final String BIZ = "work_order";
  private final OrderMapper orders;

  OrderAccess(OrderMapper orders) {
    this.orders = orders;
  }

  /** 负责人自己，或者有权看这个范围工单、事件的人。 */
  static boolean visible(Order o, CurrentUser u) {
    return o.assigneeId == u.id()
        || (u.can(Permission.OPS_VIEW) || u.can(Permission.EVENT_VIEW)) && u.canSeeOwnedBy(o.assigneeId);
  }

  @Override
  public String bizType() {
    return BIZ;
  }

  @Override
  public boolean canRead(long bizId, CurrentUser user) {
    Order o = orders.selectById(bizId);
    return o != null && visible(o, user);
  }
}
