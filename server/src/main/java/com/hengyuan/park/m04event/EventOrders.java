package com.hengyuan.park.m04event;

import java.util.Map;

/** 事件要工单做的事。M05 实现，和改事件放在同一个事务里。 */
public interface EventOrders {
  record NewOrder(long eventId, String eventNo, String title, String content, Long deviceId, Long buildingId,
      String deviceName, String assetNo, String location, long assigneeId) {}

  record Brief(Long id, String orderNo) {}

  Brief create(NewOrder order);

  /** 这个事件最近的一张工单，没有返回 null。 */
  Brief find(long eventId);

  /** 每个人手上没结束的工单数，没有的不列。 */
  Map<Long, Integer> openCounts();

  /** 复核没通过，工单还是“处理中”，负责人可以再次提交。 */
  void returned(long eventId, String reason);

  void completed(long eventId);

  /** 误报归档时关掉没结束的工单。没有就不管。 */
  void closed(long eventId, String reason);
}
