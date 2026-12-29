package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m02asset.DeviceMapper.Stats;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 给 AI 助手和日报：设备现在怎么样。设备状态不留每天的，所以只答得了今天。 */
@Component
class DeviceFacts implements AssistantSource {
  private final DeviceMapper mapper;

  DeviceFacts(DeviceMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public String need() {
    return Permission.OPS_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    if (!date.equals(LocalDate.now(JsonConfig.BEIJING))) return List.of();
    Stats s = mapper.stats();
    if (s.total() == 0) return List.of();
    Map<String, Object> data = new LinkedHashMap<>();
    data.put("设备总数 台", s.total());
    data.put("在线率 %", s.onlineRatePct());
    data.put("离线 台", s.offline());
    data.put("状态未知 台", s.unknown());
    data.put("告警 台", s.alarm());
    data.put("维修中 台", s.repairing());
    data.put("重点设备 台", s.keyCount());
    data.put("重点设备读数偏离 台", s.keyAbnormal());
    return List.of(new Fact("设备现状", OffsetDateTime.now(), "#/ops/devices", data));
  }
}
