package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.m02asset.AssetCodes.UsageType;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.stereotype.Component;

/** 基础资料里的楼栋、楼层、房间。 */
final class SpaceSheets {
  private SpaceSheets() {}

  @Mapper
  interface SpaceMapper {
    @Select("""
        SELECT id::text AS "id", code AS "编号", name AS "名称", usage_type AS "用途", area_m2::text AS "面积",
          map_x::text AS "图上横向位置 %", map_y::text AS "图上纵向位置 %"
        FROM buildings WHERE deleted_at IS NULL ORDER BY code""")
    List<Map<String, String>> buildings();

    /** 层数等楼层写完再算。 */
    @Insert("""
        INSERT INTO buildings (code, name, floor_count, usage_type, area_m2, map_x, map_y)
        VALUES (#{r.编号}, #{r.名称}, 0, #{r.用途}, #{r.面积}::numeric, #{r.图上横向位置 %}::numeric, #{r.图上纵向位置 %}::numeric)""")
    int addBuilding(@Param("r") Map<String, String> r);

    @Update("""
        UPDATE buildings SET name = #{r.名称}, usage_type = #{r.用途}, area_m2 = #{r.面积}::numeric,
          map_x = #{r.图上横向位置 %}::numeric, map_y = #{r.图上纵向位置 %}::numeric, updated_at = now()
        WHERE id = #{id}::bigint""")
    int setBuilding(@Param("id") String id, @Param("r") Map<String, String> r);

    @Update("UPDATE buildings SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopBuilding(@Param("id") String id);

    @Update("""
        UPDATE buildings b SET floor_count = f.n, updated_at = now()
        FROM (SELECT b.id, count(f.id)::int AS n FROM buildings b LEFT JOIN floors f ON f.building_id = b.id AND f.deleted_at IS NULL
          GROUP BY b.id) f
        WHERE b.id = f.id AND b.deleted_at IS NULL AND b.floor_count <> f.n""")
    int countFloors();

    @Select("SELECT id FROM buildings WHERE code = #{code} AND deleted_at IS NULL")
    Long building(@Param("code") String code);

    @Select("""
        SELECT f.id::text AS "id", b.code AS "楼栋", f.floor_no::text AS "层号", f.name AS "名称"
        FROM floors f JOIN buildings b ON b.id = f.building_id AND b.deleted_at IS NULL
        WHERE f.deleted_at IS NULL ORDER BY b.code, f.floor_no""")
    List<Map<String, String>> floors();

    @Insert("INSERT INTO floors (building_id, floor_no, name) VALUES (#{building}, #{r.层号}::int, #{r.名称})")
    int addFloor(@Param("building") long building, @Param("r") Map<String, String> r);

    @Update("UPDATE floors SET name = #{name}, updated_at = now() WHERE id = #{id}::bigint")
    int setFloor(@Param("id") String id, @Param("name") String name);

    @Update("UPDATE floors SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopFloor(@Param("id") String id);

    @Select("""
        SELECT count(*) FROM floors f WHERE f.building_id = #{building} AND f.name = #{r.名称} AND f.floor_no <> #{r.层号}::int
          AND f.deleted_at IS NULL""")
    int sameFloorName(@Param("building") long building, @Param("r") Map<String, String> r);

    @Select("""
        SELECT f.id FROM floors f JOIN buildings b ON b.id = f.building_id AND b.deleted_at IS NULL
        WHERE b.code = #{building} AND f.floor_no = #{no}::int AND f.deleted_at IS NULL""")
    Long floor(@Param("building") String building, @Param("no") String no);

    @Select("""
        SELECT r.id::text AS "id", b.code AS "楼栋", f.floor_no::text AS "楼层", r.code AS "房间号", r.name AS "名称"
        FROM rooms r JOIN floors f ON f.id = r.floor_id AND f.deleted_at IS NULL
          JOIN buildings b ON b.id = f.building_id AND b.deleted_at IS NULL
        WHERE r.deleted_at IS NULL ORDER BY b.code, f.floor_no, r.code""")
    List<Map<String, String>> rooms();

    @Insert("INSERT INTO rooms (floor_id, code, name) VALUES (#{floor}, #{r.房间号}, #{r.名称})")
    int addRoom(@Param("floor") long floor, @Param("r") Map<String, String> r);

    @Update("UPDATE rooms SET name = #{name}, updated_at = now() WHERE id = #{id}::bigint")
    int setRoom(@Param("id") String id, @Param("name") String name);

    @Update("UPDATE rooms SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopRoom(@Param("id") String id);

    record Used(int floors, int rooms, int devices) {}

    /** 还有多少楼层、房间、设备挂在下面。只传一个编号。 */
    @Select("""
        SELECT (SELECT count(*)::int FROM floors WHERE building_id = #{building}::bigint AND deleted_at IS NULL) AS floors,
          (SELECT count(*)::int FROM rooms WHERE floor_id = #{floor}::bigint AND deleted_at IS NULL) AS rooms,
          (SELECT count(*)::int FROM devices WHERE deleted_at IS NULL AND (building_id = #{building}::bigint
            OR floor_id = #{floor}::bigint OR room_id = #{room}::bigint)) AS devices""")
    Used used(@Param("building") String building, @Param("floor") String floor, @Param("room") String room);
  }

  private static void free(String column, SpaceMapper.Used u) {
    if (u.floors() > 0) throw BizException.field(column, "还有 " + u.floors() + " 层，先停用楼层");
    if (u.rooms() > 0) throw BizException.field(column, "还有 " + u.rooms() + " 间房，先停用房间");
    if (u.devices() > 0) throw BizException.field(column, "还有 " + u.devices() + " 台设备，先在“设备台账”移走");
  }

  /** 3F、3层、3 都认作 3；B1 是地下一层，认作 -1。 */
  private static void floorNo(Map<String, String> row, String column) {
    row.computeIfPresent(column, (k, v) -> v.replaceFirst("^[Bb](\\d+)[Ff层]?$", "-$1").replaceFirst("^(-?\\d+)[Ff层]$", "$1"));
  }

  @Component
  static class Buildings implements BaseDataSheet {
    private final SpaceMapper mapper;

    Buildings(SpaceMapper mapper) {
      this.mapper = mapper;
    }

    @Override
    public String name() {
      return "楼栋";
    }

    @Override
    public int order() {
      return 10;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("编号", 16).asKey(), Column.text("名称", 60).required(), Column.choice("用途", UsageType.class),
          Column.decimal("面积", "0", "99999999", 2).hint("平方米"),
          Column.decimal("图上横向位置 %", "0", "100", 3).hint("在园区航拍图上，从左边量，占图宽的百分比"),
          Column.decimal("图上纵向位置 %", "0", "100", 3).hint("从上边量，占图高的百分比"));
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.buildings();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      if (old == null) mapper.addBuilding(row);
      else mapper.setBuilding(old.get("id"), row);
    }

    @Override
    public void stop(Map<String, String> row) {
      free(STOPPED, mapper.used(row.get("id"), null, null));
      mapper.stopBuilding(row.get("id"));
    }
  }

  @Component
  static class Floors implements BaseDataSheet {
    private final SpaceMapper mapper;

    Floors(SpaceMapper mapper) {
      this.mapper = mapper;
    }

    @Override
    public String name() {
      return "楼层";
    }

    @Override
    public int order() {
      return 20;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("楼栋", 16).asKey().hint("写楼栋编号"),
          Column.integer("层号", -20, 200).asKey().hint("地下一层写 -1 或 B1"), Column.text("名称", 20).required().hint("例 3F"));
    }

    @Override
    public void tidy(Map<String, String> row) {
      floorNo(row, "层号");
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.floors();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      Long building = mapper.building(row.get("楼栋"));
      if (building == null) throw BizException.field("楼栋", "没有编号是“" + row.get("楼栋") + "”的楼栋");
      // 导入设备时按名称找楼层，同一栋不能重名
      if (mapper.sameFloorName(building, row) > 0) throw BizException.field("名称", "这栋楼已经有一层叫“" + row.get("名称") + "”");
      if (old == null) mapper.addFloor(building, row);
      else mapper.setFloor(old.get("id"), row.get("名称"));
    }

    @Override
    public void stop(Map<String, String> row) {
      free(STOPPED, mapper.used(null, row.get("id"), null));
      mapper.stopFloor(row.get("id"));
    }

    @Override
    public void finish() {
      mapper.countFloors();
    }
  }

  @Component
  static class Rooms implements BaseDataSheet {
    private final SpaceMapper mapper;

    Rooms(SpaceMapper mapper) {
      this.mapper = mapper;
    }

    @Override
    public String name() {
      return "房间";
    }

    @Override
    public int order() {
      return 30;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("楼栋", 16).asKey().hint("写楼栋编号"), Column.integer("楼层", -20, 200).asKey().hint("写层号，3F 也认"),
          Column.text("房间号", 30).asKey(), Column.text("名称", 60).required());
    }

    @Override
    public void tidy(Map<String, String> row) {
      floorNo(row, "楼层");
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.rooms();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      if (old != null) {
        mapper.setRoom(old.get("id"), row.get("名称"));
        return;
      }
      Long floor = mapper.floor(row.get("楼栋"), row.get("楼层"));
      if (floor == null) throw BizException.field("楼层", "“楼层”表里没有 " + row.get("楼栋") + " 的 " + row.get("楼层") + " 层");
      mapper.addRoom(floor, row);
    }

    @Override
    public void stop(Map<String, String> row) {
      free(STOPPED, mapper.used(null, null, row.get("id")));
      mapper.stopRoom(row.get("id"));
    }
  }
}
