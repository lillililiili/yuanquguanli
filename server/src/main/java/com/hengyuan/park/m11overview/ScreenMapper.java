package com.hengyuan.park.m11overview;

import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/** 园区大屏的查询，只读视图。 */
@Mapper
interface ScreenMapper {
  /** online 为空表示一台都没上报过。 */
  record Devices(Long id, Integer total, Integer online, Integer offline) {}

  record FloorRow(Long buildingId, Long floorId, Integer floorNo, String floorName) {}

  record Zone(String zone, Integer total, Integer free) {}

  String COUNT = """
      , count(*)::int AS total,
        CASE WHEN count(last_collected_at) > 0 THEN (count(*) FILTER (WHERE connection = 'ONLINE'))::int END AS online,
        (count(*) FILTER (WHERE connection = 'OFFLINE'))::int AS offline FROM v_device_state""";

  @Select("SELECT building_id AS id" + COUNT + " WHERE building_id IS NOT NULL GROUP BY 1")
  List<Devices> byBuilding();

  @Select("SELECT floor_id AS id" + COUNT + " WHERE floor_id IS NOT NULL GROUP BY 1")
  List<Devices> byFloor();

  @Select("SELECT building_id, floor_id, floor_no, floor_name FROM v_floor ORDER BY building_id, floor_no")
  List<FloorRow> floors();

  @Select("SELECT zone, total, free FROM v_parking_zone ORDER BY zone")
  List<Zone> zones();
}
