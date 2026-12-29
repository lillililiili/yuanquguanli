package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.m02asset.AssetCodes.DeviceCategory;
import com.hengyuan.park.m02asset.AssetCodes.DisplayStatus;
import com.hengyuan.park.m02asset.AssetCodes.UsageType;
import java.math.BigDecimal;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 楼栋、楼层、房间。 */
@RestController
@RequestMapping("/api/v1")
@RequirePermission(Permission.TWIN_VIEW)
class SpaceController {
  record Building(Long id, String code, String name, Integer floorCount, BigDecimal areaM2, UsageType usageType,
      BigDecimal mapX, BigDecimal mapY) {}

  record FloorBrief(Long id, Integer floorNo, String name, int deviceCount) {}

  record BuildingDetail(Long id, String code, String name, Integer floorCount, BigDecimal areaM2, UsageType usageType,
      BigDecimal mapX, BigDecimal mapY, List<FloorBrief> floors) {}

  record FloorRow(Long id, String name, Integer floorNo, Long buildingId, String buildingName) {}

  record RoomRow(Long id, String code, String name, String polygon) {}

  record Room(Long id, String code, String name, JsonNode polygon) {}

  record FloorDevice(Long id, String name, String assetNo, String pointCode, Long roomId, DeviceCategory category,
      DisplayStatus displayStatus) {}

  /** planUrl 是楼层图纸，等 docs/01 的 Q08，现在都是空的。 */
  record FloorDetail(Long id, String name, Integer floorNo, Long buildingId, String buildingName, String planUrl,
      List<Room> rooms, List<FloorDevice> devices) {}

  @Mapper
  interface SpaceMapper {
    String BUILDING = "SELECT id, code, name, floor_count, area_m2, usage_type, map_x, map_y FROM buildings WHERE deleted_at IS NULL ";

    @Select(BUILDING + "ORDER BY id")
    List<Building> buildings();

    @Select(BUILDING + "AND id = #{id}")
    Building building(@Param("id") long id);

    @Select("""
        SELECT f.id, f.floor_no, f.name, count(d.device_id)::int AS device_count
        FROM floors f LEFT JOIN v_device_state d ON d.floor_id = f.id
        WHERE f.building_id = #{id} AND f.deleted_at IS NULL GROUP BY f.id ORDER BY f.floor_no DESC""")
    List<FloorBrief> floors(@Param("id") long id);

    @Select("""
        SELECT f.id, f.name, f.floor_no, b.id AS building_id, b.name AS building_name
        FROM floors f JOIN buildings b ON b.id = f.building_id
        WHERE f.id = #{id} AND f.deleted_at IS NULL AND b.deleted_at IS NULL""")
    FloorRow floor(@Param("id") long id);

    @Select("SELECT id, code, name, polygon::text AS polygon FROM rooms WHERE floor_id = #{id} AND deleted_at IS NULL ORDER BY code, id")
    List<RoomRow> rooms(@Param("id") long id);

    @Select("""
        SELECT device_id AS id, name, asset_no, point_code, room_id, category, display_status
        FROM v_device_state WHERE floor_id = #{id} ORDER BY asset_no""")
    List<FloorDevice> devices(@Param("id") long id);
  }

  private final SpaceMapper mapper;
  private final JsonMapper json;

  SpaceController(SpaceMapper mapper, JsonMapper json) {
    this.mapper = mapper;
    this.json = json;
  }

  @LoginOnly
  @GetMapping("/buildings")
  ApiResponse<List<Building>> buildings() {
    return ApiResponse.ok(mapper.buildings());
  }

  @GetMapping("/buildings/{id}")
  ApiResponse<BuildingDetail> building(@PathVariable long id) {
    Building b = mapper.building(id);
    if (b == null) throw BizException.notFound();
    return ApiResponse.ok(new BuildingDetail(b.id(), b.code(), b.name(), b.floorCount(), b.areaM2(), b.usageType(), b.mapX(),
        b.mapY(), mapper.floors(id)));
  }

  @GetMapping("/floors/{id}")
  ApiResponse<FloorDetail> floor(@PathVariable long id) {
    FloorRow f = mapper.floor(id);
    if (f == null) throw BizException.notFound();
    List<Room> rooms = mapper.rooms(id).stream()
        .map(r -> new Room(r.id(), r.code(), r.name(), r.polygon() == null ? null : json.readTree(r.polygon()))).toList();
    return ApiResponse.ok(new FloorDetail(f.id(), f.name(), f.floorNo(), f.buildingId(), f.buildingName(), null, rooms,
        mapper.devices(id)));
  }
}
