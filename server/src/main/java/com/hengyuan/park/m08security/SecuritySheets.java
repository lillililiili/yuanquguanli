package com.hengyuan.park.m08security;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.BaseDataSheet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.stereotype.Component;

/** 基础资料里的防区，和每台摄像机做哪些识别。 */
final class SecuritySheets {
  private static final String CAMERA = "摄像机点位编号";
  private static final String DETECTOR = "探测器点位编号";

  private SecuritySheets() {}

  @Mapper
  interface SecuritySheetMapper {
    @Select("""
        SELECT z.id::text AS "id", z.code AS "编号", z.name AS "名称", coalesce(d.point_code, d.asset_no) AS "探测器点位编号",
          coalesce(v.point_code, v.asset_no) AS "摄像机点位编号", z.alarm_signal_no AS "alarm"
        FROM perimeter_zones z LEFT JOIN v_device_state d ON d.device_id = z.device_id
          LEFT JOIN cameras c ON c.id = z.camera_id AND c.deleted_at IS NULL LEFT JOIN v_device_state v ON v.device_id = c.device_id
        WHERE z.deleted_at IS NULL ORDER BY z.code""")
    List<Map<String, String>> zones();

    @Insert("""
        INSERT INTO perimeter_zones (code, name, device_id, camera_id)
        VALUES (#{r.编号}, #{r.名称}, #{device,jdbcType=BIGINT}, #{camera,jdbcType=BIGINT})""")
    int addZone(@Param("r") Map<String, String> r, @Param("device") Long device, @Param("camera") Long camera);

    @Update("""
        UPDATE perimeter_zones SET name = #{r.名称}, device_id = #{device,jdbcType=BIGINT}, camera_id = #{camera,jdbcType=BIGINT},
          updated_at = now() WHERE id = #{id}::bigint""")
    int setZone(@Param("id") String id, @Param("r") Map<String, String> r, @Param("device") Long device, @Param("camera") Long camera);

    @Select("SELECT code FROM perimeter_zones WHERE device_id = #{device} AND code <> #{code} AND deleted_at IS NULL LIMIT 1")
    String otherZone(@Param("device") long device, @Param("code") String code);

    @Update("UPDATE perimeter_zones SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopZone(@Param("id") String id);

    @Select("SELECT id FROM cameras WHERE device_id = #{device} AND deleted_at IS NULL")
    Long camera(@Param("device") long device);

    record Named(String code, String name) {}

    @Select("SELECT code, name FROM ai_algorithms ORDER BY id")
    List<Named> algorithms();

    @Select("""
        SELECT x.id::text AS "id", coalesce(d.point_code, d.asset_no) AS "摄像机点位编号", a.code AS "识别种类"
        FROM camera_algorithms x JOIN ai_algorithms a ON a.id = x.algorithm_id
          JOIN cameras c ON c.id = x.camera_id AND c.deleted_at IS NULL JOIN v_device_state d ON d.device_id = c.device_id
        ORDER BY 2, a.id""")
    List<Map<String, String>> assigned();

    @Insert("INSERT INTO camera_algorithms (camera_id, algorithm_id) SELECT #{camera}, id FROM ai_algorithms WHERE code = #{code}")
    int assign(@Param("camera") long camera, @Param("code") String code);

    @Delete("DELETE FROM camera_algorithms WHERE id = #{id}::bigint")
    int unassign(@Param("id") String id);
  }

  private static Long camera(SecuritySheetMapper mapper, AssetDirectory assets, String code) {
    Long device = assets.deviceId(code);
    if (device == null) throw BaseDataSheet.noDevice(CAMERA, code);
    Long camera = mapper.camera(device);
    if (camera == null) throw BizException.field(CAMERA, "“" + code + "”不是摄像机");
    return camera;
  }

  @Component
  static class Zones implements BaseDataSheet {
    private final SecuritySheetMapper mapper;
    private final AssetDirectory assets;
    private final CameraRegistry cameras;

    Zones(SecuritySheetMapper mapper, AssetDirectory assets, CameraRegistry cameras) {
      this.mapper = mapper;
      this.assets = assets;
      this.cameras = cameras;
    }

    @Override
    public String name() {
      return "防区";
    }

    @Override
    public int order() {
      return 110;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("编号", 20).asKey(), Column.text("名称", 60).required(),
          Column.text(DETECTOR, 40).hint("类型是周界探测器的设备"), Column.text(CAMERA, 40).hint("报警时看哪台摄像机"));
    }

    /** 刚导入的摄像机可能还没登记。 */
    @Override
    public void prepare() {
      cameras.sync();
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.zones();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      String code = row.get(DETECTOR);
      Long device = assets.deviceId(code);
      if (code != null) {
        if (device == null) throw BaseDataSheet.noDevice(DETECTOR, code);
        if (!"PERIMETER".equals(assets.device(device).category())) throw BizException.field(DETECTOR, "“" + code + "”不是周界探测器");
        String other = mapper.otherZone(device, row.get("编号"));
        if (other != null) throw BizException.field(DETECTOR, "已经给防区 " + other + " 用了");
      }
      Long camera = row.get(CAMERA) == null ? null : camera(mapper, assets, row.get(CAMERA));
      if (old == null) mapper.addZone(row, device, camera);
      else mapper.setZone(old.get("id"), row, device, camera);
    }

    @Override
    public void stop(Map<String, String> row) {
      if (row.get("alarm") != null) throw BizException.field(STOPPED, "正在报警，恢复后再停用");
      mapper.stopZone(row.get("id"));
    }
  }

  @Component
  static class Assignments implements BaseDataSheet {
    private final SecuritySheetMapper mapper;
    private final AssetDirectory assets;
    private final CameraRegistry cameras;

    Assignments(SecuritySheetMapper mapper, AssetDirectory assets, CameraRegistry cameras) {
      this.mapper = mapper;
      this.assets = assets;
      this.cameras = cameras;
    }

    @Override
    public String name() {
      return "摄像机识别";
    }

    @Override
    public int order() {
      return 120;
    }

    @Override
    public List<Column> columns() {
      Map<String, String> kinds = new LinkedHashMap<>();
      mapper.algorithms().forEach(a -> kinds.put(a.code(), a.name()));
      return List.of(Column.text(CAMERA, 40).asKey(),
          Column.choice("识别种类", kinds).asKey().hint("一台摄像机做几种就写几行；在“智慧安防”页启用后才生效"));
    }

    @Override
    public void prepare() {
      cameras.sync();
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.assigned();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      mapper.assign(camera(mapper, assets, row.get(CAMERA)), row.get("识别种类"));
    }

    @Override
    public void stop(Map<String, String> row) {
      mapper.unassign(row.get("id"));
    }
  }
}
