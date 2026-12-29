package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 算法服务建议一个削峰方案。M03 从 MQTT 主题 park/{gatewayCode}/strategies 收到后发，M06 用 @EventListener 收。
 * 设备和指令 M03 都查过，有一步不能执行就整个不发。同一个 source 里 strategyNo 不重复，收的一方要去重。
 *
 * @param forecastPeakKw 预计最高负荷，没给为 null
 * @param expectedCutKw 预计能降多少，没给为 null
 */
public record StrategySuggested(String source, String strategyNo, String modelName, String title, OffsetDateTime startAt,
    OffsetDateTime endAt, BigDecimal forecastPeakKw, BigDecimal expectedCutKw, List<Action> actions) {
  /**
   * @param action 给人看的话，例“温度设定调到 22 ℃”
   * @param cutKw 这一步能降多少，没给为 null
   */
  public record Action(long deviceId, String deviceName, String command, Map<String, Object> params, String action,
      BigDecimal cutKw) {}
}
