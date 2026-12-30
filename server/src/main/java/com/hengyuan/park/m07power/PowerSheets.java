package com.hengyuan.park.m07power;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.m07power.PowerTypes.Metric;
import com.hengyuan.park.m07power.PowerTypes.NodeType;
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

/** 基础资料里的接线图：元件、连线、元件的哪个量取哪个测点。 */
final class PowerSheets {
  private static final String DEVICE = "设备点位编号";
  private static final Map<String, String> METRICS = new LinkedHashMap<>();

  static {
    METRICS.put(Metric.SWITCH.name(), "开关位置");
    METRICS.put(Metric.VOLTAGE_KV.name(), "电压 kV");
    METRICS.put(Metric.CURRENT_A.name(), "电流 A");
    METRICS.put(Metric.POWER_KW.name(), "有功功率 kW");
    METRICS.put(Metric.APPARENT_KVA.name(), "视在功率 kVA");
    METRICS.put(Metric.OIL_TEMP_C.name(), "变压器温度 ℃");
    METRICS.put(Metric.POWER_FACTOR.name(), "功率因数");
    METRICS.put(Metric.FREQUENCY_HZ.name(), "频率 Hz");
    METRICS.put(Metric.THDU_PCT.name(), "电压总谐波畸变率 %");
    METRICS.put(Metric.UNBALANCE_PCT.name(), "三相不平衡度 %");
    METRICS.put(Metric.SOC_PCT.name(), "储能电量 %");
    METRICS.put(Metric.AVAILABLE_KWH.name(), "可放电量 kWh");
    METRICS.put(Metric.TODAY_KWH.name(), "今日发电 kWh");
  }

  private PowerSheets() {}

  @Mapper
  interface PowerSheetMapper {
    @Select("""
        SELECT n.id::text AS "id", n.code AS "编号", n.name AS "名称", n.type AS "类型",
          coalesce(d.point_code, d.asset_no) AS "设备点位编号", n.voltage_level AS "电压等级",
          n.rated_capacity_kva::text AS "额定容量", n.pos_x::text AS "横坐标", n.pos_y::text AS "纵坐标"
        FROM power_nodes n LEFT JOIN v_device_state d ON d.device_id = n.device_id
        WHERE n.deleted_at IS NULL ORDER BY n.id""")
    List<Map<String, String>> nodes();

    @Insert("""
        INSERT INTO power_nodes (code, name, type, device_id, voltage_level, rated_capacity_kva, pos_x, pos_y)
        VALUES (#{r.编号}, #{r.名称}, #{r.类型}, #{device,jdbcType=BIGINT}, #{r.电压等级}, #{r.额定容量}::numeric,
          #{r.横坐标}::numeric, #{r.纵坐标}::numeric)""")
    int addNode(@Param("r") Map<String, String> r, @Param("device") Long device);

    @Update("""
        UPDATE power_nodes SET name = #{r.名称}, type = #{r.类型}, device_id = #{device,jdbcType=BIGINT},
          voltage_level = #{r.电压等级}, rated_capacity_kva = #{r.额定容量}::numeric, pos_x = #{r.横坐标}::numeric,
          pos_y = #{r.纵坐标}::numeric, updated_at = now()
        WHERE id = #{id}::bigint""")
    int setNode(@Param("id") String id, @Param("r") Map<String, String> r, @Param("device") Long device);

    @Update("UPDATE power_nodes SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopNode(@Param("id") String id);

    @Select("SELECT id FROM power_nodes WHERE code = #{code} AND deleted_at IS NULL")
    Long node(@Param("code") String code);

    record Used(int links, int maps, int plans) {}

    @Select("""
        SELECT (SELECT count(*)::int FROM power_links WHERE deleted_at IS NULL
            AND (from_node_id = #{id}::bigint OR to_node_id = #{id}::bigint)) AS links,
          (SELECT count(*)::int FROM power_point_maps WHERE node_id = #{id}::bigint) AS maps,
          (SELECT count(*)::int FROM storage_plans WHERE node_id = #{id}::bigint AND status IN ('PENDING','SENT','RUNNING')) AS plans""")
    Used used(@Param("id") String id);

    @Select("""
        SELECT l.id::text AS "id", a.code AS "从元件", b.code AS "到元件" FROM power_links l
          JOIN power_nodes a ON a.id = l.from_node_id AND a.deleted_at IS NULL
          JOIN power_nodes b ON b.id = l.to_node_id AND b.deleted_at IS NULL
        WHERE l.deleted_at IS NULL ORDER BY l.id""")
    List<Map<String, String>> links();

    @Insert("INSERT INTO power_links (from_node_id, to_node_id) VALUES (#{from}, #{to})")
    int addLink(@Param("from") long from, @Param("to") long to);

    @Update("UPDATE power_links SET deleted_at = now(), updated_at = now() WHERE id = #{id}::bigint")
    int stopLink(@Param("id") String id);

    @Select("""
        SELECT m.id::text AS "id", n.code AS "元件", m.metric AS "量", coalesce(d.point_code, d.asset_no) AS "设备点位编号",
          p.code AS "测点编号"
        FROM power_point_maps m JOIN power_nodes n ON n.id = m.node_id AND n.deleted_at IS NULL
          LEFT JOIN v_device_point p ON p.point_id = m.point_id LEFT JOIN v_device_state d ON d.device_id = p.device_id
        ORDER BY m.id""")
    List<Map<String, String>> maps();

    @Select("SELECT point_id FROM v_device_point WHERE device_id = #{device} AND code = #{code}")
    Long point(@Param("device") long device, @Param("code") String code);

    /** 换了测点，上一个测点的最新值就不能再显示。 */
    @Insert("""
        INSERT INTO power_point_maps (node_id, metric, point_id) VALUES (#{node}, #{metric}, #{point})
        ON CONFLICT (node_id, metric) DO UPDATE SET point_id = excluded.point_id, last_value = NULL, last_text = NULL,
          last_quality = NULL, last_collected_at = NULL, updated_at = now()""")
    int setMap(@Param("node") long node, @Param("metric") String metric, @Param("point") long point);

    @Delete("DELETE FROM power_point_maps WHERE id = #{id}::bigint")
    int removeMap(@Param("id") String id);
  }

  private static long node(PowerSheetMapper mapper, Map<String, String> row, String column) {
    Long id = mapper.node(row.get(column));
    if (id == null) throw BizException.field(column, "没有编号是“" + row.get(column) + "”的元件");
    return id;
  }

  @Component
  static class Nodes implements BaseDataSheet {
    private final PowerSheetMapper mapper;
    private final AssetDirectory assets;

    Nodes(PowerSheetMapper mapper, AssetDirectory assets) {
      this.mapper = mapper;
      this.assets = assets;
    }

    @Override
    public String name() {
      return "接线图元件";
    }

    @Override
    public int order() {
      return 130;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("编号", 40).asKey(), Column.text("名称", 60).required().hint("要分两行显示，中间写 |"),
          Column.choice("类型", NodeType.class).required(), Column.text(DEVICE, 40).hint("设备台账里的点位编号，没有的写资产编号"),
          Column.text("电压等级", 10).hint("例 10kV"), Column.decimal("额定容量", "0.01", "99999999", 2).hint("变压器填 kVA，才能算负载率；储能填最大充放电功率 kW，才能编充放电计划"),
          Column.decimal("横坐标", "-99999", "99999", 2).required().hint("图上从左往右"),
          Column.decimal("纵坐标", "-99999", "99999", 2).required().hint("图上从上往下"));
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.nodes();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      Long device = assets.deviceId(row.get(DEVICE));
      if (device == null && row.get(DEVICE) != null) throw BaseDataSheet.noDevice(DEVICE, row.get(DEVICE));
      if (old == null) mapper.addNode(row, device);
      else mapper.setNode(old.get("id"), row, device);
    }

    @Override
    public void stop(Map<String, String> row) {
      var u = mapper.used(row.get("id"));
      if (u.plans() > 0) throw BizException.field(STOPPED, "还有没执行完的充放电计划");
      if (u.links() > 0) throw BizException.field(STOPPED, "还连着 " + u.links() + " 条线，先停用连线");
      if (u.maps() > 0) throw BizException.field(STOPPED, "还有 " + u.maps() + " 个读数，先停用元件读数");
      mapper.stopNode(row.get("id"));
    }
  }

  @Component
  static class Links implements BaseDataSheet {
    private final PowerSheetMapper mapper;

    Links(PowerSheetMapper mapper) {
      this.mapper = mapper;
    }

    @Override
    public String name() {
      return "接线图连线";
    }

    @Override
    public int order() {
      return 140;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("从元件", 40).asKey().hint("写元件编号"), Column.text("到元件", 40).asKey().hint("写元件编号"));
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.links();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      if (row.get("从元件").equals(row.get("到元件"))) throw BizException.field("到元件", "不能连到自己");
      mapper.addLink(node(mapper, row, "从元件"), node(mapper, row, "到元件"));
    }

    @Override
    public void stop(Map<String, String> row) {
      mapper.stopLink(row.get("id"));
    }
  }

  @Component
  static class Maps implements BaseDataSheet {
    private final PowerSheetMapper mapper;
    private final AssetDirectory assets;

    Maps(PowerSheetMapper mapper, AssetDirectory assets) {
      this.mapper = mapper;
      this.assets = assets;
    }

    @Override
    public String name() {
      return "元件读数";
    }

    @Override
    public int order() {
      return 150;
    }

    @Override
    public List<Column> columns() {
      return List.of(Column.text("元件", 40).asKey().hint("写元件编号"), Column.choice("量", METRICS).asKey(),
          Column.text(DEVICE, 40).required().hint("设备台账里的点位编号，没有的写资产编号"), Column.text("测点编号", 40).required());
    }

    @Override
    public List<Map<String, String>> rows() {
      return mapper.maps();
    }

    @Override
    public void save(Map<String, String> row, Map<String, String> old) {
      Long device = assets.deviceId(row.get(DEVICE));
      if (device == null) throw BaseDataSheet.noDevice(DEVICE, row.get(DEVICE));
      Long point = mapper.point(device, row.get("测点编号"));
      if (point == null) throw BizException.field("测点编号", "这台设备没有测点“" + row.get("测点编号") + "”");
      mapper.setMap(node(mapper, row, "元件"), row.get("量"), point);
    }

    @Override
    public void stop(Map<String, String> row) {
      mapper.removeMap(row.get("id"));
    }
  }
}
