package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** 报告警信号。M04 提供，要不要生成事件、归到哪个事件由 M04 决定。 */
public interface AlarmReporter {
  /**
   * @param source 谁报的，决定事件来源显示什么：M04、M06、M07 是“规则触发”，M08、M10 是“模型识别”，
   *     其他写法如 FIRE、PERIMETER 是“子系统上报”。周界报警来自围栏，不是识别出来的，填 PERIMETER
   * @param signalNo 对方的编号，同一个来源里不重复；重复报只算一次
   * @param category 事件类别码，见 docs/02 第 3.3 节
   * @param level 建议的等级码
   * @param value 触发时的数值，没有填 null
   * @param outdoor 设备不在楼里时写在哪，例：东侧围栏。在楼里填 null，位置从设备上取
   */
  record Signal(String source, String signalNo, String category, String level, String title, String content, Long deviceId,
      BigDecimal value, BigDecimal threshold, String unit, OffsetDateTime occurredAt, String outdoor) {
    public Signal(String source, String signalNo, String category, String level, String title, String content, Long deviceId,
        BigDecimal value, BigDecimal threshold, String unit, OffsetDateTime occurredAt) {
      this(source, signalNo, category, level, title, content, deviceId, value, threshold, unit, occurredAt, null);
    }
  }

  void report(Signal signal);

  /** 告警恢复了。事件不会因此自动归档。 */
  void recovered(String source, String signalNo, OffsetDateTime recoveredAt);

  /** 告警还没恢复，事件却已经归档了，返回归档时间；别的情况返回 null。报的人要用新编号重新报一条，不然没人知道还在告警。 */
  OffsetDateTime archivedAt(String source, String signalNo);
}
