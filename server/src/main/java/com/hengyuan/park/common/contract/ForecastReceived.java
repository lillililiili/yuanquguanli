package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * 算法服务报来一批预测。M03 从 MQTT 主题 park/{gatewayCode}/forecasts 收到、查过格式后发，用 @EventListener 收：
 * LOAD 归 M06，PEOPLE_LEAVE 和 CAR_LEAVE 归 M09。同一种预测里 batchNo 不重复，收的一方要去重。
 *
 * @param kind LOAD 园区负荷（kW）、PEOPLE_LEAVE 离园人数、CAR_LEAVE 离园车辆数
 * @param points 1 到 1500 个，时间不重复，值不是负数
 */
public record ForecastReceived(String source, String batchNo, String kind, String modelName, OffsetDateTime generatedAt,
    List<Point> points) {
  public record Point(OffsetDateTime time, BigDecimal value) {}
}
