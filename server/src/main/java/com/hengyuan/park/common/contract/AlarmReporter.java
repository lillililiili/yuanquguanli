package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** 报告警信号。M04 提供，要不要生成事件、归到哪个事件由 M04 决定。 */
public interface AlarmReporter {
  /**
   * @param source 谁报的，例 M06、M08、FIRE
   * @param signalNo 对方的编号，同一个来源里不重复；重复报只算一次
   * @param category 事件类别码，见 docs/02 第 3.3 节
   * @param level 建议的等级码
   * @param value 触发时的数值，没有填 null
   */
  record Signal(String source, String signalNo, String category, String level, String title, String content, Long deviceId,
      BigDecimal value, BigDecimal threshold, String unit, OffsetDateTime occurredAt) {}

  void report(Signal signal);

  /** 告警恢复了。事件不会因此自动归档。 */
  void recovered(String source, String signalNo, OffsetDateTime recoveredAt);
}
