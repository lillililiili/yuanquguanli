package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * 收到一批读数，已经存好。M03 发，M04 判断规则、M06 和 M07 汇总时用 @EventListener 收。
 * backfilled=true 是断网后补传的旧数据，只能补历史，不能拿来报警或改实时值。
 */
public record ReadingsReceived(List<Reading> items) {
  public record Reading(long pointId, long deviceId, String pointCode, BigDecimal value, String text, String quality,
      OffsetDateTime collectedAt, boolean backfilled) {}
}
