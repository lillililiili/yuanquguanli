package com.hengyuan.park.m09access;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.m09access.Codes.SubjectType;
import com.hengyuan.park.m09access.Codes.UsageType;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.stereotype.Component;

/** 基础资料里的出入口、人员、车辆、车位。 */
final class AccessSheets {
  private AccessSheets() {}

  @Mapper
  interface AccessSheetMapper {
    @Select("""
        SELECT g.id::text AS "id", g.code AS "编号", g.name AS "名称", g.type AS "类型",
          coalesce(d.point_code, d.asset_no) AS "设备点位编号"
        FROM gates g LEFT JOIN v_device_state d ON d.device_id = g.device_id WHERE g.deleted_at IS NULL ORDER BY g.id""")
    List<Map<String, String>> gates();

    @Insert("INSERT INTO gates (code, name, type, device_id) VALUES (#{r.编号}, #{r.名称}, #{r.类型}, #{device,jdbcType=BIGINT})")
    int addGate(@Param("r") Map<String, String> r, @Param("device") Long device);

    @Update("""
        UPDATE gates SET name = #{r.名称}, type = #{r.类型}, device_id = #{device,jdbcType=BIGINT}, updated_at = now()
        WHERE id = #{id}::bigint""")
    int setGate(@Param("id") String id, @Param("r") Map<String, String> r, @Param("device") Long device);

    @Update("UPDATE gates SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopGate(@Param("id") String id);

    @Select("""
        SELECT id::text AS "id", person_no AS "工号", name AS "姓名", department AS "部门", phone AS "电话", type AS "类型",
          user_id::text AS "平台账号"
        FROM people WHERE deleted_at IS NULL ORDER BY person_no""")
    List<Map<String, String>> people();

    @Insert("""
        INSERT INTO people (person_no, name, department, phone, type, user_id)
        VALUES (#{r.工号}, #{r.姓名}, #{r.部门}, #{r.电话}, #{r.类型}, #{user,jdbcType=BIGINT})""")
    int addPerson(@Param("r") Map<String, String> r, @Param("user") Long user);

    @Update("""
        UPDATE people SET name = #{r.姓名}, department = #{r.部门}, phone = #{r.电话}, type = #{r.类型},
          user_id = #{user,jdbcType=BIGINT}, updated_at = now()
        WHERE id = #{id}::bigint""")
    int setPerson(@Param("id") String id, @Param("r") Map<String, String> r, @Param("user") Long user);

    @Update("UPDATE people SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopPerson(@Param("id") String id);

    @Select("SELECT id FROM people WHERE person_no = #{no} AND deleted_at IS NULL")
    Long person(@Param("no") String no);

    @Select("SELECT string_agg(plate_no, '、' ORDER BY plate_no) FROM vehicles WHERE person_id = #{id}::bigint AND deleted_at IS NULL")
    String platesOf(@Param("id") String personId);

    @Select("""
        SELECT v.id::text AS "id", v.plate_no AS "车牌", p.person_no AS "工号", v.type AS "类型"
        FROM vehicles v LEFT JOIN people p ON p.id = v.person_id AND p.deleted_at IS NULL
        WHERE v.deleted_at IS NULL ORDER BY v.plate_no""")
    List<Map<String, String>> vehicles();

    @Insert("INSERT INTO vehicles (plate_no, person_id, type) VALUES (#{r.车牌}, #{person,jdbcType=BIGINT}, #{r.类型})")
    int addVehicle(@Param("r") Map<String, String> r, @Param("person") Long person);

    @Update("UPDATE vehicles SET person_id = #{person,jdbcType=BIGINT}, type = #{r.类型}, updated_at = now() WHERE id = #{id}::bigint")
    int setVehicle(@Param("id") String id, @Param("r") Map<String, String> r, @Param("person") Long person);

    @Update("UPDATE vehicles SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopVehicle(@Param("id") String id);

    @Select("""
        SELECT id::text AS "id", space_no AS "车位号", zone AS "区", CASE WHEN has_charger THEN '是' ELSE '否' END AS "有充电桩",
          usage_type AS "用途"
        FROM parking_spaces WHERE deleted_at IS NULL ORDER BY space_no""")
    List<Map<String, String>> spaces();

    @Insert("""
        INSERT INTO parking_spaces (space_no, zone, has_charger, usage_type)
        VALUES (#{r.车位号}, #{r.区}, #{r.有充电桩} = '是', #{r.用途})""")
    int addSpace(@Param("r") Map<String, String> r);

    @Update("""
        UPDATE parking_spaces SET zone = #{r.区}, has_charger = #{r.有充电桩} = '是', usage_type = #{r.用途}, updated_at = now()
        WHERE id = #{id}::bigint""")
    int setSpace(@Param("id") String id, @Param("r") Map<String, String> r);

    /** 占着或留着的不动，返回 0。 */
    @Update("""
        UPDATE parking_spaces SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint AND status = 'FREE'
          AND NOT EXISTS (SELECT 1 FROM parking_sessions WHERE space_id = #{id}::bigint AND left_at IS NULL)""")
    int stopSpace(@Param("id") String id);

    @Select("SELECT plate_no FROM parking_sessions WHERE space_id = #{id}::bigint AND left_at IS NULL LIMIT 1")
    String parked(@Param("id") String id);
  }

  @Component
  static class Gates implements BaseDataSheet {
    private static final String DEVICE = "设备点位编号";
    private final AccessSheetMapper mapper;
    private final AssetDirectory assets;

    Gates(AccessSheetMapper mapper, AssetDirectory assets) {
      this.mapper = mapper;
      this.assets = assets;
    }

    @Override
    public String name() {
      return "出入口";
    }

    @Override
    public int order() {
      return 70;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("编号", 20).asKey().hint("和闸机、道闸报上来的编号一样"), Column.text("名称", 60).required(),
          Column.choice("类型", SubjectType.class).required(), Column.text(DEVICE, 40).hint("设备台账里的点位编号，没有的写资产编号"));
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.gates();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      Long device = assets.deviceId(row.get(DEVICE));
      if (device == null && row.get(DEVICE) != null) throw BaseDataSheet.noDevice(DEVICE, row.get(DEVICE));
      if (old == null) mapper.addGate(row, device);
      else mapper.setGate(old.get("id"), row, device);
    }

    @Override
    public void stop(Map<String, String> row) {
      mapper.stopGate(row.get("id"));
    }
  }

  @Component
  static class People implements BaseDataSheet {
    private final AccessSheetMapper mapper;
    private final UserDirectory users;

    People(AccessSheetMapper mapper, UserDirectory users) {
      this.mapper = mapper;
      this.users = users;
    }

    @Override
    public String name() {
      return "人员";
    }

    @Override
    public int order() {
      return 80;
    }

    @Override
    public List<Column> columns() {
      Map<String, String> types = new LinkedHashMap<>();
      types.put("EMPLOYEE", "员工");
      types.put("RESIDENT", "驻场人员");
      return List.of(Column.text("工号", 40).asKey(), Column.text("姓名", 40).required(), Column.text("部门", 60),
          Column.text("电话", 20).hide(), Column.choice("类型", types).required(), Column.text("平台账号", 40).hint("能登录本平台的才填"));
    }

    @Override
    public List<Map<String, String>> rows() {
      Map<Long, String> names = users.usernames();
      List<Map<String, String>> rows = mapper.people();
      rows.forEach(r -> r.computeIfPresent("平台账号", (k, id) -> names.get(Long.valueOf(id))));
      return rows;
    }

    @Override
    public void saveAll(List<Change> changes, Batch batch) {
      Map<Long, String> names = users.usernames();
      for (Change c : changes) {
        batch.run(List.of(c), () -> {
          String account = c.row().get("平台账号");
          Long user = account == null ? null : names.entrySet().stream().filter(e -> e.getValue().equalsIgnoreCase(account))
              .map(Map.Entry::getKey).findFirst().orElseThrow(() -> BizException.field("平台账号", "没有账号“" + account + "”"));
          if (c.old() == null) mapper.addPerson(c.row(), user);
          else mapper.setPerson(c.old().get("id"), c.row(), user);
        });
      }
    }

    @Override
    public void stop(Map<String, String> row) {
      String plates = mapper.platesOf(row.get("id"));
      if (plates != null) throw BizException.field(STOPPED, "名下还有车 " + plates + "，先停用车辆或换车主");
      mapper.stopPerson(row.get("id"));
    }
  }

  @Component
  static class Vehicles implements BaseDataSheet {
    private final AccessSheetMapper mapper;

    Vehicles(AccessSheetMapper mapper) {
      this.mapper = mapper;
    }

    @Override
    public String name() {
      return "车辆";
    }

    @Override
    public int order() {
      return 90;
    }

    @Override
    public List<Column> columns() {
      Map<String, String> types = new LinkedHashMap<>();
      types.put("EMPLOYEE", "员工车");
      types.put("OFFICIAL", "公务车");
      types.put("OTHER", "其他");
      return List.of(Column.text("车牌", 16).asKey().hint("例 鲁A12345"), Column.text("工号", 40).hint("车主的工号"),
          Column.choice("类型", types).required());
    }

    @Override
    public void tidy(Map<String, String> row) {
      row.computeIfPresent("车牌", (k, v) -> Plates.clean(v));
    }

    @Override
    public String columnOf(String field) {
      return field.equals("plateNo") ? "车牌" : field;
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.vehicles();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      Plates.require(row.get("车牌"));
      Long person = row.get("工号") == null ? null : mapper.person(row.get("工号"));
      if (person == null && row.get("工号") != null) throw BizException.field("工号", "“人员”表里没有工号“" + row.get("工号") + "”");
      if (old == null) mapper.addVehicle(row, person);
      else mapper.setVehicle(old.get("id"), row, person);
    }

    @Override
    public void stop(Map<String, String> row) {
      mapper.stopVehicle(row.get("id"));
    }
  }

  @Component
  static class Spaces implements BaseDataSheet {
    private final AccessSheetMapper mapper;

    Spaces(AccessSheetMapper mapper) {
      this.mapper = mapper;
    }

    @Override
    public String name() {
      return "车位";
    }

    @Override
    public int order() {
      return 100;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("车位号", 16).asKey(), Column.text("区", 8).required(), Column.yes("有充电桩"),
          Column.choice("用途", UsageType.class).required());
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.spaces();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      if (old == null) mapper.addSpace(row);
      else mapper.setSpace(old.get("id"), row);
    }

    @Override
    public void stop(Map<String, String> row) {
      if (mapper.stopSpace(row.get("id")) > 0) return;
      String plate = mapper.parked(row.get("id"));
      throw BizException.field(STOPPED, plate == null ? "已留给访客，等访客离开或取消后再停用" : "停着 " + plate + "，车走了再停用");
    }
  }
}
