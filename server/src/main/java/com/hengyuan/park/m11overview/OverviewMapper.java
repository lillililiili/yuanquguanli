package com.hengyuan.park.m11overview;

import java.math.BigDecimal;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/** 只查视图，不写表。 */
@Mapper
interface OverviewMapper {
  /** 在线率和设备台账一个算法，一台都没上报过时为空。 */
  record DeviceCount(int total, int onlineCount, BigDecimal onlineRatePct) {}

  /** 一台都没上报过时 onlineCount 为 null，页面写“未接入”。 */
  record Count(int total, Integer onlineCount) {}

  record KindCount(long buildingId, String kind, int total, Integer onlineCount) {}

  @Select("""
      SELECT count(*)::int AS total, count(*) FILTER (WHERE connection = 'ONLINE')::int AS online_count,
        CASE WHEN bool_or(connection <> 'UNKNOWN') THEN round(100.0 * count(*) FILTER (WHERE connection = 'ONLINE') / count(*), 1) END AS online_rate_pct
      FROM v_device_state""")
  DeviceCount devices();

  @Select("""
      SELECT building_id, kind, count(*)::int AS total,
        CASE WHEN bool_or(connection <> 'UNKNOWN') THEN count(*) FILTER (WHERE connection = 'ONLINE')::int END AS online_count
      FROM (SELECT building_id, connection, CASE WHEN category = 'CAMERA' THEN 'CAMERA' WHEN subsystem_code = 'FIRE' THEN 'FIRE'
          WHEN category IN ('DOOR', 'GATE') THEN 'DOOR' END AS kind
        FROM v_device_state WHERE building_id IS NOT NULL) d
      WHERE kind IS NOT NULL GROUP BY building_id, kind""")
  List<KindCount> byBuilding();
}
