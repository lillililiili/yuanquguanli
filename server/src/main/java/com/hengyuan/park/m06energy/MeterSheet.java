package com.hengyuan.park.m06energy;

import static com.hengyuan.park.common.contract.BaseDataSheet.number;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.BuildingBrief;
import com.hengyuan.park.common.contract.AssetDirectory.FloorBrief;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.m06energy.EnergyTypes.Category;
import com.hengyuan.park.m06energy.EnergyTypes.Scope;
import com.hengyuan.park.m06energy.ParameterService.MeterRequest;
import jakarta.validation.Validator;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Component;

/** 基础资料里的电表。检查和“能源参数”页上一块块登记时用的是同一段。 */
@Component
class MeterSheet implements BaseDataSheet {
  private static final Map<String, String> COLUMN = Map.of("meterNo", "编号", "name", "名称", "pointId", "测点编号",
      "parentMeterId", "上级电表", "scope", "范围", "category", "分项", "buildingId", "楼栋", "floorId", "楼层", "ratio", "倍率");

  @Mapper
  interface MeterSheetQuery {
    @Select("""
        SELECT m.id::text AS "id", m.meter_no AS "编号", m.name AS "名称", coalesce(d.point_code, d.asset_no) AS "设备点位编号",
          p.code AS "测点编号", u.meter_no AS "上级电表", m.scope AS "范围", m.category AS "分项", m.building_id::text AS "楼栋",
          m.floor_id::text AS "楼层", m.ratio::text AS "倍率"
        FROM energy_meters m LEFT JOIN v_device_state d ON d.device_id = m.device_id
          LEFT JOIN v_device_point p ON p.point_id = m.point_id
          LEFT JOIN energy_meters u ON u.id = m.parent_meter_id AND u.deleted_at IS NULL
        WHERE m.deleted_at IS NULL ORDER BY m.meter_no""")
    List<Map<String, String>> rows();

    @Select("SELECT id FROM energy_meters WHERE meter_no = #{no} AND deleted_at IS NULL")
    Long id(@Param("no") String no);

    @Select("SELECT point_id FROM v_device_point WHERE device_id = #{device} AND code = #{code}")
    Long point(@Param("device") long device, @Param("code") String code);
  }

  private final MeterSheetQuery query;
  private final ParameterService service;
  private final AssetDirectory assets;
  private final Validator validator;

  MeterSheet(MeterSheetQuery query, ParameterService service, AssetDirectory assets, Validator validator) {
    this.query = query;
    this.service = service;
    this.assets = assets;
    this.validator = validator;
  }

  @Override
  public String name() {
    return "电表";
  }

  @Override
  public int order() {
    return 50;
  }

  @Override
  public List<Column> columns() {
    return List.of(Column.text("编号", 40).asKey(), Column.text("名称", 80).required(),
        Column.text("设备点位编号", 40).required().hint("设备台账里的点位编号，没有的写资产编号"),
        Column.text("测点编号", 40).required().hint("累计电量取哪个测点"), Column.text("上级电表", 40).hint("写上级的编号"),
        Column.choice("范围", Scope.class).required(), Column.choice("分项", Category.class).hint("范围是分项时必填"),
        Column.text("楼栋", 16).hint("写楼栋编号，范围是楼栋、楼层时必填"), Column.integer("楼层", -20, 200).hint("写层号，范围是楼层时必填"),
        Column.decimal("倍率", "0.01", "99999999", 2).orElse("1"));
  }

  /** 用不上的列不留，和一块块登记时一样。 */
  @Override
  public void tidy(Map<String, String> row) {
    String scope = row.get("范围");
    if (!Scope.CATEGORY.text().equals(scope)) row.remove("分项");
    if (Scope.PARK.text().equals(scope)) row.remove("楼栋");
    if (Scope.PARK.text().equals(scope) || Scope.BUILDING.text().equals(scope)) row.remove("楼层");
    row.computeIfPresent("楼层", (k, v) -> v.replaceFirst("^[Bb](\\d+)[Ff层]?$", "-$1").replaceFirst("^(-?\\d+)[Ff层]$", "$1"));
  }

  @Override
  public String columnOf(String field) {
    return COLUMN.getOrDefault(field, field);
  }

  @Override
  public List<Map<String, String>> rows() {
    Map<String, String> buildings = assets.buildings().stream().collect(Collectors.toMap(b -> b.id().toString(), BuildingBrief::code));
    Map<String, String> floors = assets.floors().stream().collect(Collectors.toMap(f -> f.id().toString(), f -> "" + f.floorNo()));
    List<Map<String, String>> rows = query.rows();
    for (Map<String, String> r : rows) {
      r.computeIfPresent("楼栋", (k, id) -> buildings.get(id));
      r.computeIfPresent("楼层", (k, id) -> floors.get(id));
    }
    return rows;
  }

  /** 上级电表可以写在下面几行，先写上级。 */
  @Override
  public void saveAll(List<Change> changes, Batch batch) {
    Map<String, Long> buildings = assets.buildings().stream().collect(Collectors.toMap(BuildingBrief::code, BuildingBrief::id));
    List<FloorBrief> floors = assets.floors();
    List<Change> rest = new ArrayList<>(changes);
    while (!rest.isEmpty()) {
      Set<String> waiting = rest.stream().filter(c -> c.old() == null).map(c -> c.row().get("编号")).collect(Collectors.toSet());
      List<Change> now = rest.stream().filter(c -> !waiting.contains(c.row().getOrDefault("上级电表", ""))).toList();
      if (now.isEmpty()) now = List.copyOf(rest); // 互相挂着，写的时候会报上级不存在
      for (Change c : now) batch.run(List.of(c), () -> save(c, buildings, floors));
      rest.removeAll(now);
    }
  }

  private void save(Change c, Map<String, Long> buildings, List<FloorBrief> floors) {
    Map<String, String> r = c.row();
    Long device = assets.deviceId(r.get("设备点位编号"));
    if (device == null) throw BaseDataSheet.noDevice("设备点位编号", r.get("设备点位编号"));
    Long point = query.point(device, r.get("测点编号"));
    if (point == null) throw BizException.field("测点编号", "这台设备没有测点“" + r.get("测点编号") + "”");
    Long parent = r.get("上级电表") == null ? null : query.id(r.get("上级电表"));
    if (r.get("上级电表") != null && parent == null) throw BizException.field("上级电表", "没有编号是“" + r.get("上级电表") + "”的电表");
    Long building = r.get("楼栋") == null ? null : buildings.get(r.get("楼栋"));
    if (r.get("楼栋") != null && building == null) throw BizException.field("楼栋", "没有编号是“" + r.get("楼栋") + "”的楼栋");
    Long floor = null;
    if (r.get("楼层") != null) {
      if (building == null) throw BizException.field("楼栋", "填了楼层就要填楼栋");
      int no = Integer.parseInt(r.get("楼层"));
      floor = floors.stream().filter(f -> f.buildingId().equals(building) && f.floorNo() == no).map(FloorBrief::id).findFirst()
          .orElseThrow(() -> BizException.field("楼层", "这栋楼没有 " + no + " 层"));
    }
    MeterRequest q = new MeterRequest(r.get("编号"), r.get("名称"), point, parent, Scope.valueOf(r.get("范围")),
        r.get("分项") == null ? null : Category.valueOf(r.get("分项")), building, floor, number(r.get("倍率")));
    BaseDataSheet.check(validator, q);
    service.saveMeter(c.old() == null ? null : Long.valueOf(c.old().get("id")), q);
  }

  /** 先停下级，再停上级。 */
  @Override
  public void stopAll(List<Change> changes, Batch batch) {
    List<Change> rest = new ArrayList<>(changes);
    while (!rest.isEmpty()) {
      Set<String> parents = rest.stream().map(c -> c.old().getOrDefault("上级电表", "")).collect(Collectors.toSet());
      List<Change> now = rest.stream().filter(c -> !parents.contains(c.row().get("编号"))).toList();
      if (now.isEmpty()) now = List.copyOf(rest);
      for (Change c : now) batch.run(List.of(c), () -> stop(c.old()));
      rest.removeAll(now);
    }
  }

  @Override
  public void stop(Map<String, String> row) {
    service.deleteMeter(Long.parseLong(row.get("id")));
  }
}
