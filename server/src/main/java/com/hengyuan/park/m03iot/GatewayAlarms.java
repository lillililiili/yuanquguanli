package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.AlarmReporter.Signal;
import com.hengyuan.park.m03iot.IotMapper.GatewayAlarm;
import java.time.OffsetDateTime;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 网关掉线报告警，连上报恢复。掉一个网关，下面几百台设备都看不到，只报一条。 */
@Component
class GatewayAlarms {
  static final String SOURCE = "GATEWAY";
  private final IotMapper mapper;
  private final AlarmReporter alarms;

  GatewayAlarms(IotMapper mapper, AlarmReporter alarms) {
    this.mapper = mapper;
    this.alarms = alarms;
  }

  @Transactional
  public void check() {
    OffsetDateTime now = OffsetDateTime.now();
    for (GatewayAlarm g : mapper.gatewayAlarms()) {
      if (g.isOver()) {
        mapper.setGatewayAlarm(g.id(), null);
        alarms.recovered(SOURCE, g.signalNo(), now);
      } else if (g.signalNo() == null || alarms.archivedAt(SOURCE, g.signalNo()) != null) {
        String no = "G" + g.id() + "-" + now.toInstant().toEpochMilli();
        mapper.setGatewayAlarm(g.id(), no);
        alarms.report(new Signal(SOURCE, no, "DEVICE", "IMPORTANT", "网关掉线：" + g.name() + "（" + g.code() + "）",
            "3 分钟没收到消息" + (g.deviceCount() == 0 ? "" : "，" + g.deviceCount() + " 台设备看不到实时数据"), null, null, null, null, now));
      }
    }
  }
}
