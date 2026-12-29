package com.hengyuan.park.m04event;

import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import java.time.OffsetDateTime;
import java.util.List;

/** 现场处置推进事件。只给 M05 用，要和改工单放在同一个事务里。 */
public interface EventFlow {
  /** 改工单前先锁事件，两边加锁的顺序才一致，不会互相等。 */
  void lock(long eventId);

  void accepted(long eventId, OffsetDateTime at);

  void arrived(long eventId, OffsetDateTime at);

  void submitted(long eventId, String result, OffsetDateTime at);

  /** 能派单的人：在岗的运维人员、安保人员。不是就报填写错误。 */
  UserBrief handler(long userId);

  /** 全部能派单的人。 */
  List<UserBrief> handlers();

  void reassigned(long eventId, long assigneeId, String reason);
}
