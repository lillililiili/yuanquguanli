package com.hengyuan.park.m04event;

import java.util.Collection;

/** 发站内通知。给 M05 派工单、改派时用。同一单据、同一人、同一标题只发一次。 */
public interface Notifier {
  /** @param bizType event 或 work_order */
  void send(String bizType, long bizId, Collection<Long> receiverIds, String title, String content);
}
