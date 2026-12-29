package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.contract.EventDirectory;
import com.hengyuan.park.common.contract.EventDirectory.OpenEvent;
import com.hengyuan.park.m02asset.AssetCodes.DeviceCategory;
import com.hengyuan.park.m02asset.AssetCodes.DisplayStatus;
import com.hengyuan.park.m02asset.AssetCodes.EventLevel;
import com.hengyuan.park.m02asset.AssetCodes.UsageType;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.Comparator;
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

  record FloorCount(Long id, Integer floorNo, String name, int deviceCount, int offlineCount) {}

  /** topLevel 是没归档事件里最急的一级，没有事件时为空。 */
  record FloorBrief(Long id, Integer floorNo, String name, int deviceCount, int offlineCount, int openEventCount,
      EventLevel topLevel) {}

  record BuildingCount(Long buildingId, int deviceCount, int offlineCount) {}

  record BuildingStatus(Long buildingId, int deviceCount, int offlineCount, int openEventCount, EventLevel topLevel) {}

  record Items<T>(List<T> items) {}

  record EventBrief(Long id, String eventNo, String title, EventLevel level, Long deviceId, Long floorId, Long roomId,
      OffsetDateTime occurredAt) {}

  record BuildingDetail(Long id, String code, String name, Integer floorCount, BigDecimal areaM2, UsageType usageType,
      BigDecimal mapX, BigDecimal mapY, int deviceCount, int offlineCount, List<FloorBrief> floors, List<EventBrief> events) {}

  record FloorRow(Long id, String name, Integer floorNo, Long buildingId, String buildingName) {}

  record RoomRow(Long id, String code, String name, String polygon) {}

  record Room(Long id, String code, String name, JsonNode polygon) {}

  record FloorDevice(Long id, String name, String assetNo, String pointCode, Long roomId, DeviceCategory category,
      boolean controllable, DisplayStatus displayStatus) {}

  /** planUrl 是楼层图纸，等 docs/01 的 Q08，现在都是空的。 */
  record FloorDetail(Long id, String name, Integer floorNo, Long buildingId, String buildingName, String planUrl,
      List<Room> rooms, List<FloorDevice> devices, List<EventBrief> events) {}

  @Mapper
  interface SpaceMapper {
    String BUILDING = "SELECT id, code, name, floor_count, area_m2, usage_type, map_x, map_y FROM buildings WHERE deleted_at IS NULL ";

    @Select(BUILDING + "ORDER BY id")
    List<Building> buildings();

    @Select(BUILDING + "AND id = #{id}")
    Building building(@Param("id") long id);

    @Select("""
        SELECT b.id AS building_id, count(d.device_id)::int AS device_count,
          count(*) FILTER (WHERE d.display_status = 'OFFLINE')::int AS offline_count
        FROM buildings b LEFT JOIN v_device_state d ON d.building_id = b.id
        WHERE b.deleted_at IS NULL GROUP BY b.id ORDER BY b.id""")
    List<BuildingCount> buildingCounts();

    @Select("""
        SELECT f.id, f.floor_no, f.name, count(d.device_id)::int AS device_count,
          count(*) FILTER (WHERE d.display_status = 'OFFLINE')::int AS offline_count
        FROM floors f LEFT JOIN v_device_state d ON d.floor_id = f.id
        WHERE f.building_id = #{id} AND f.deleted_at IS NULL GROUP BY f.id ORDER BY f.floor_no DESC""")
    List<FloorCount> floors(@Param("id") long id);

    @Select("""
        SELECT f.id, f.name, f.floor_no, b.id AS building_id, b.name AS building_name
        FROM floors f JOIN buildings b ON b.id = f.building_id
        WHERE f.id = #{id} AND f.deleted_at IS NULL AND b.deleted_at IS NULL""")
    FloorRow floor(@Param("id") long id);

    @Select("SELECT id, code, name, polygon::text AS polygon FROM rooms WHERE floor_id = #{id} AND deleted_at IS NULL ORDER BY code, id")
    List<RoomRow> rooms(@Param("id") long id);

    @Select("""
        SELECT device_id AS id, name, asset_no, point_code, room_id, category, controllable, display_status
        FROM v_device_state WHERE floor_id = #{id} ORDER BY asset_no""")
    List<FloorDevice> devices(@Param("id") long id);
  }

  private final SpaceMapper mapper;
  private final EventDirectory events;
  private final JsonMapper json;

  SpaceController(SpaceMapper mapper, EventDirectory events, JsonMapper json) {
    this.mapper = mapper;
    this.events = events;
    this.json = json;
  }

  @LoginOnly
  @GetMapping("/buildings")
  ApiResponse<List<Building>> buildings() {
    return ApiResponse.ok(mapper.buildings());
  }

  /** 每栋楼现在有几台设备、几台离线、几件没归档的事件。 */
  @GetMapping("/buildings/status")
  ApiResponse<Items<BuildingStatus>> status() {
    List<OpenEvent> open = events.open();
    return ApiResponse.ok(new Items<>(mapper.buildingCounts().stream().map(b -> {
      List<OpenEvent> here = open.stream().filter(e -> b.buildingId().equals(e.buildingId())).toList();
      return new BuildingStatus(b.buildingId(), b.deviceCount(), b.offlineCount(), here.size(), top(here));
    }).toList()));
  }

  private static EventLevel top(List<OpenEvent> list) {
    return list.stream().map(e -> EventLevel.valueOf(e.level())).min(Comparator.naturalOrder()).orElse(null);
  }

  /** 最急的在前，同级的新的在前。 */
  private static List<EventBrief> briefs(List<OpenEvent> list) {
    return list.stream().map(e -> new EventBrief(e.id(), e.eventNo(), e.title(), EventLevel.valueOf(e.level()), e.deviceId(),
            e.floorId(), e.roomId(), e.occurredAt()))
        .sorted(Comparator.comparing(EventBrief::level).thenComparing(EventBrief::occurredAt, Comparator.reverseOrder())).toList();
  }

  @GetMapping("/buildings/{id}")
  ApiResponse<BuildingDetail> building(@PathVariable long id) {
    Building b = mapper.building(id);
    if (b == null) throw BizException.notFound();
    List<OpenEvent> open = events.open().stream().filter(e -> b.id().equals(e.buildingId())).toList();
    List<FloorBrief> floors = mapper.floors(id).stream().map(f -> {
      List<OpenEvent> here = open.stream().filter(e -> f.id().equals(e.floorId())).toList();
      return new FloorBrief(f.id(), f.floorNo(), f.name(), f.deviceCount(), f.offlineCount(), here.size(), top(here));
    }).toList();
    BuildingCount count = mapper.buildingCounts().stream().filter(c -> b.id().equals(c.buildingId())).findFirst().orElseThrow();
    return ApiResponse.ok(new BuildingDetail(b.id(), b.code(), b.name(), b.floorCount(), b.areaM2(), b.usageType(), b.mapX(),
        b.mapY(), count.deviceCount(), count.offlineCount(), floors, briefs(open)));
  }

  @GetMapping("/floors/{id}")
  ApiResponse<FloorDetail> floor(@PathVariable long id) {
    FloorRow f = mapper.floor(id);
    if (f == null) throw BizException.notFound();
    List<Room> rooms = mapper.rooms(id).stream()
        .map(r -> new Room(r.id(), r.code(), r.name(), r.polygon() == null ? null : json.readTree(r.polygon()))).toList();
    return ApiResponse.ok(new FloorDetail(f.id(), f.name(), f.floorNo(), f.buildingId(), f.buildingName(), null, rooms,
        mapper.devices(id), briefs(events.open().stream().filter(e -> f.id().equals(e.floorId())).toList())));
  }
}
