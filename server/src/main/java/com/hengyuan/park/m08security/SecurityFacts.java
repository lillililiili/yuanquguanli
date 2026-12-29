package com.hengyuan.park.m08security;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m08security.Codes.ZoneStatus;
import com.hengyuan.park.m08security.SecurityMapper.Summary;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** 给 AI 助手和日报的安防数。摄像机、算法、防区只有现在的，查以前的日期时不给。 */
@Component
class SecurityFacts implements AssistantSource {
  private final SecurityMapper mapper;

  SecurityFacts(SecurityMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public String need() {
    return Permission.SECURITY_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    boolean today = date.equals(LocalDate.now(JsonConfig.BEIJING));
    OffsetDateTime start = date.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    Summary s = mapper.summary(start, start.plusDays(1));
    // 以前的某天什么都没记到，分不清是没事还是系统没在用，不给 0。识别数在从没识别过时是空的
    boolean seen = s.todayRecognitionCount() != null && s.todayRecognitionCount() > 0;
    if (!today && s.todayEventCount() == 0 && !seen) return List.of();
    Map<String, Object> d = new LinkedHashMap<>();
    d.put("安防告警件数", s.todayEventCount());
    d.put("没归档的安防告警件数", s.todayOpenEventCount());
    d.put("识别记录条数", s.todayRecognitionCount());
    if (today) {
      d.put("摄像机台数", s.cameraCount());
      d.put("摄像机在线台数", s.cameraOnlineCount());
      d.put("启用的识别算法", s.algorithmEnabledCount());
      d.put("周界防区个数", s.zoneCount());
      d.put("已布防的防区个数", s.zoneArmedCount());
      d.put("正在告警的防区个数", mapper.zones().stream().filter(z -> z.status() == ZoneStatus.ALARM).count());
    }
    return List.of(new Fact("安防", null, "#/security", d));
  }
}
