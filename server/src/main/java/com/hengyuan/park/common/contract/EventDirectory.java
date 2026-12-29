package com.hengyuan.park.common.contract;

import java.time.OffsetDateTime;
import java.util.List;

/** 查没归档的事件。M04 提供，按当前登录人的数据范围过滤，新发生的在前。 */
public interface EventDirectory {
  /** place 是给人看的位置，例“综合办公楼 3F”，没有为 null。 */
  record OpenEvent(Long id, String eventNo, String title, String category, String categoryText, String level, String levelText,
      String status, String statusText, Long deviceId, Long buildingId, Long floorId, Long roomId, String place,
      OffsetDateTime occurredAt) {}

  List<OpenEvent> open();
}
