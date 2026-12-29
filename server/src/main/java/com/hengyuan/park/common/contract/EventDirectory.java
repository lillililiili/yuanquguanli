package com.hengyuan.park.common.contract;

import java.time.OffsetDateTime;
import java.util.List;

/** 查没归档的事件。M04 提供，按当前登录人的数据范围过滤。 */
public interface EventDirectory {
  record OpenEvent(Long id, String eventNo, String title, String category, String level, Long deviceId, Long buildingId,
      Long floorId, Long roomId, OffsetDateTime occurredAt) {}

  List<OpenEvent> open();
}
