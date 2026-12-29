package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m03iot.Codes.DisplayStatus;
import com.hengyuan.park.m03iot.IotMapper.State;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 设备显示状态。变了就推送到页面。 */
@Service
class DeviceStates {
  /** 一次变这么多台时只推一条“请刷新”，例如整个网关断了。 */
  private static final int MANY = 50;

  record StateView(Long id, DisplayStatus displayStatus, OffsetDateTime lastCollectedAt) {}

  private final IotMapper mapper;
  private final PushHub push;

  DeviceStates(IotMapper mapper, PushHub push) {
    this.mapper = mapper;
    this.push = push;
  }

  void push(List<State> changed) {
    if (changed.size() > MANY) {
      push.publish("device", "refresh", null, null, u -> true);
      return;
    }
    for (State s : changed) {
      push.publish("device", "state", String.valueOf(s.deviceId()),
          new StateView(s.deviceId(), s.displayStatus(), s.lastCollectedAt()), u -> true);
    }
  }

  void changeCounts(long deviceId, int alarms, int repairs) {
    State s = mapper.changeCounts(deviceId, alarms, repairs);
    if (s != null) push(List.of(s));
  }

  @Transactional
  public void refresh() {
    mapper.closeSilentGateways();
    push(mapper.refreshConnections());
  }
}
