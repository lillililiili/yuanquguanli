package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.contract.AssetDirectory;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Service;

@Service
class AssetDirectoryImpl implements AssetDirectory {
  record DeviceRow(Long id, String assetNo, String pointCode, String name, String category, Boolean controllable,
      Long buildingId, String buildingName, Long floorId, String floorName, Long roomId, String roomName) {}

  @Mapper
  interface Query {
    @Select("""
        SELECT d.id, d.asset_no, d.point_code, d.name, d.category, d.controllable, d.building_id,
          b.name AS building_name, d.floor_id, f.name AS floor_name, d.room_id, r.name AS room_name
        FROM devices d LEFT JOIN buildings b ON b.id = d.building_id LEFT JOIN floors f ON f.id = d.floor_id
          LEFT JOIN rooms r ON r.id = d.room_id
        WHERE d.id = #{id}""")
    DeviceRow device(@Param("id") long id);

    @Select("""
        SELECT b.id AS building_id, b.name AS building_name, f.id AS floor_id, f.name AS floor_name,
          r.id AS room_id, r.name AS room_name
        FROM buildings b
          LEFT JOIN floors f ON f.building_id = b.id AND f.id = #{floorId,jdbcType=BIGINT} AND f.deleted_at IS NULL
          LEFT JOIN rooms r ON r.floor_id = f.id AND r.id = #{roomId,jdbcType=BIGINT} AND r.deleted_at IS NULL
        WHERE b.id = #{buildingId} AND b.deleted_at IS NULL""")
    Place place(@Param("buildingId") long buildingId, @Param("floorId") Long floorId, @Param("roomId") Long roomId);

    @Select("SELECT id, code, name, usage_type, map_x, map_y FROM buildings WHERE deleted_at IS NULL ORDER BY id")
    List<BuildingBrief> buildings();
  }

  private final Query query;

  AssetDirectoryImpl(Query query) {
    this.query = query;
  }

  @Override
  public DeviceBrief device(long id) {
    DeviceRow d = query.device(id);
    if (d == null) return null;
    return new DeviceBrief(d.id(), d.assetNo(), d.pointCode(), d.name(), d.category(), d.controllable(),
        new Place(d.buildingId(), d.buildingName(), d.floorId(), d.floorName(), d.roomId(), d.roomName()));
  }

  @Override
  public Place place(long buildingId, Long floorId, Long roomId) {
    Place p = query.place(buildingId, floorId, roomId);
    if (p == null || (floorId != null && p.floorId() == null) || (roomId != null && p.roomId() == null)) return null;
    return p;
  }

  @Override
  public List<BuildingBrief> buildings() {
    return query.buildings();
  }
}
