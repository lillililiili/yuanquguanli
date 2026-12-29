package com.hengyuan.park.m02asset;

import static com.hengyuan.park.common.contract.BaseDataSheet.number;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.m02asset.DeviceController.PointRequest;
import com.hengyuan.park.m02asset.DeviceMapper.PointConfig;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Component;

/** 基础资料里的测点。一台设备的测点一起写，检查和“设备台账”里改测点用的是同一段。 */
@Component
class PointSheet implements BaseDataSheet {
  private static final String DEVICE = "设备点位编号";
  private static final Pattern FIELD = Pattern.compile("points\\[(\\d+)]\\.(\\w+)");
  private static final Map<String, String> COLUMN = Map.of("code", "测点编号", "name", "名称", "unit", "单位", "gatewayId", "网关",
      "sourceAddress", "对方地址", "scale", "倍率", "sampleSeconds", "采集间隔（秒）", "normalMin", "正常下限", "normalMax", "正常上限");

  record Gateway(Long id, String code) {}

  @Mapper
  interface PointQuery {
    @Select("""
        SELECT p.id::text AS "id", p.device_id::text AS "device", coalesce(d.point_code, d.asset_no) AS "设备点位编号",
          p.code AS "测点编号", p.name AS "名称", p.unit AS "单位", g.code AS "网关", p.source_address AS "对方地址",
          p.scale::text AS "倍率", p.sample_seconds::text AS "采集间隔（秒）", p.normal_min::text AS "正常下限", p.normal_max::text AS "正常上限"
        FROM device_points p JOIN devices d ON d.id = p.device_id AND d.deleted_at IS NULL
          LEFT JOIN gateways g ON g.id = p.gateway_id
        WHERE p.deleted_at IS NULL ORDER BY 3, p.id""")
    List<Map<String, String>> rows();

    @Select("SELECT id, code FROM gateways WHERE deleted_at IS NULL")
    List<Gateway> gateways();
  }

  private final PointQuery query;
  private final DeviceService devices;
  private final AssetDirectory assets;
  private final Validator validator;

  PointSheet(PointQuery query, DeviceService devices, AssetDirectory assets, Validator validator) {
    this.query = query;
    this.devices = devices;
    this.assets = assets;
    this.validator = validator;
  }

  @Override
  public String name() {
    return "测点";
  }

  @Override
  public int order() {
    return 40;
  }

  @Override
  public List<Column> columns() {
    return List.of(Column.text(DEVICE, 40).asKey().hint("设备台账里的点位编号，没有的写资产编号"),
        Column.text("测点编号", 40).asKey().hint("字母开头，只用字母、数字和下划线，例 temp_c"), Column.text("名称", 40).required(),
        Column.text("单位", 16), Column.text("网关", 40).hint("“接入网关”页里的编号"), Column.text("对方地址", 200).hint("这个测点在对方系统里的地址，和网关一起填"),
        Column.decimal("倍率", "-999999", "999999", 6).orElse("1"), Column.integer("采集间隔（秒）", 1, 86400).orElse("60"),
        Column.decimal("正常下限", "-9999999999", "9999999999", 4), Column.decimal("正常上限", "-9999999999", "9999999999", 4));
  }

  @Override
  public List<Map<String, String>> rows() {
    return query.rows();
  }

  @Override
  public void saveAll(List<Change> changes, Batch batch) {
    Map<String, Long> gateways = query.gateways().stream().collect(Collectors.toMap(Gateway::code, Gateway::id));
    Map<String, List<Change>> byDevice = changes.stream()
        .collect(Collectors.groupingBy(c -> c.row().get(DEVICE), LinkedHashMap::new, Collectors.toList()));
    byDevice.forEach((code, mine) -> batch.run(mine, () -> save(code, mine, gateways)));
  }

  private void save(String code, List<Change> mine, Map<String, Long> gateways) {
    Long device = assets.deviceId(code);
    if (device == null) throw BaseDataSheet.noDevice(DEVICE, code);
    Map<String, Change> todo = mine.stream().collect(Collectors.toMap(c -> c.row().get("测点编号"), c -> c));
    List<PointRequest> points = new ArrayList<>();
    Map<Integer, Change> at = new HashMap<>();
    for (PointConfig p : devices.points(device)) {
      Change c = todo.remove(p.code());
      if (c != null) at.put(points.size(), c);
      points.add(c == null ? keep(p) : request(p.id(), c, gateways));
    }
    for (Change c : mine) {
      if (!todo.containsKey(c.row().get("测点编号"))) continue;
      at.put(points.size(), c);
      points.add(request(null, c, gateways));
    }
    if (points.size() > 200) throw BizException.field(DEVICE, "一台设备最多 200 个测点");
    try {
      devices.savePoints(device, points);
    } catch (BizException e) {
      throw onRow(e, at, mine.getFirst());
    }
  }

  private PointRequest request(Long id, Change c, Map<String, Long> gateways) {
    Map<String, String> r = c.row();
    String gateway = r.get("网关");
    if (gateway != null && !gateways.containsKey(gateway)) {
      throw new RowError(c, "网关", "没有“" + gateway + "”，先在“接入网关”页加");
    }
    PointRequest q = new PointRequest(id, r.get("测点编号"), r.get("名称"), r.get("单位"), gateway == null ? null : gateways.get(gateway),
        r.get("对方地址"), number(r.get("倍率")), Integer.valueOf(r.get("采集间隔（秒）")), number(r.get("正常下限")), number(r.get("正常上限")));
    for (ConstraintViolation<PointRequest> v : validator.validate(q)) {
      throw new RowError(c, COLUMN.get(v.getPropertyPath().toString()), v.getMessage());
    }
    return q;
  }

  private static PointRequest keep(PointConfig p) {
    return new PointRequest(p.id(), p.code(), p.name(), p.unit(), p.gatewayId(), p.sourceAddress(), p.scale(), p.sampleSeconds(),
        p.normalMin(), p.normalMax());
  }

  /** 服务报的是第几个测点、哪个字段，换成第几行、哪一列。 */
  private static RuntimeException onRow(BizException e, Map<Integer, Change> at, Change first) {
    if (e.data() instanceof Map<?, ?> d && d.get("fieldErrors") instanceof Map<?, ?> f) {
      for (var x : f.entrySet()) {
        Matcher m = FIELD.matcher(String.valueOf(x.getKey()));
        if (m.matches()) {
          return new RowError(at.getOrDefault(Integer.valueOf(m.group(1)), first), COLUMN.get(m.group(2)), String.valueOf(x.getValue()));
        }
      }
    }
    return e;
  }

  @Override
  public void stop(Map<String, String> row) {
    long device = Long.parseLong(row.get("device"));
    devices.savePoints(device, devices.points(device).stream().filter(p -> !p.id().toString().equals(row.get("id")))
        .map(PointSheet::keep).toList());
  }
}
