package com.hengyuan.park.m02asset;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.DeviceDiagnosed;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m02asset.AssetCodes.DeviceCategory;
import com.hengyuan.park.m02asset.AssetCodes.DisplayStatus;
import com.hengyuan.park.m02asset.DeviceController.PointRequest;
import com.hengyuan.park.m02asset.DeviceController.SaveRequest;
import com.hengyuan.park.m02asset.DeviceMapper.CategoryStats;
import com.hengyuan.park.m02asset.DeviceMapper.Device;
import com.hengyuan.park.m02asset.DeviceMapper.DeviceRow;
import com.hengyuan.park.m02asset.DeviceMapper.Filter;
import com.hengyuan.park.m02asset.DeviceMapper.KeyDevice;
import com.hengyuan.park.m02asset.DeviceMapper.PointConfig;
import com.hengyuan.park.m02asset.DeviceMapper.Stats;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
class DeviceService {
  private static final Map<String, String> SORTABLE =
      Map.of("assetNo", "asset_no", "name", "name", "commissionedOn", "commissioned_on");

  record Point(Long id, String code, String name, String unit, BigDecimal normalMin, BigDecimal normalMax) {}

  record DeviceDetail(Long id, String assetNo, String pointCode, String name, DeviceCategory category, String model,
      String manufacturer, String serialNo, String subsystemCode, String subsystemName, Long buildingId, String buildingName,
      Long floorId, String floorName, Long roomId, String roomName, Boolean isKey, Boolean controllable,
      DisplayStatus displayStatus, BigDecimal healthScore, String healthNote, OffsetDateTime healthScoredAt,
      LocalDate commissionedOn, OffsetDateTime lastMaintainedAt,
      JsonNode ratedParams, List<Point> points) {}

  private final DeviceMapper mapper;
  private final AssetDirectory assets;
  private final JsonMapper json;

  DeviceService(DeviceMapper mapper, AssetDirectory assets, JsonMapper json) {
    this.mapper = mapper;
    this.assets = assets;
    this.json = json;
  }

  PageResult<DeviceRow> list(Filter filter, PageQuery q) {
    return PageResult.of(mapper.page(q.toPage(SORTABLE, "assetNo"), filter), r -> r);
  }

  List<CategoryStats> statsByCategory() {
    return mapper.statsByCategory();
  }

  Stats stats() {
    return mapper.stats();
  }

  List<KeyDevice> keyDevices() {
    return mapper.keyDevices();
  }

  DeviceDetail detail(long id) {
    DeviceRow r = mapper.row(id);
    Device d = mapper.selectById(id);
    if (r == null || d == null) throw BizException.notFound();
    String params = mapper.ratedParams(id);
    return new DeviceDetail(r.id(), r.assetNo(), r.pointCode(), r.name(), r.category(), r.model(), d.manufacturer, d.serialNo,
        r.subsystemCode(), r.subsystemName(), r.buildingId(), r.buildingName(), r.floorId(), r.floorName(), r.roomId(),
        r.roomName(), r.isKey(), r.controllable(), r.displayStatus(), r.healthScore(), d.healthNote, d.healthScoredAt,
        r.commissionedOn(), r.lastMaintainedAt(), params == null ? null : json.readTree(params),
        mapper.points(id).stream().map(p -> new Point(p.id(), p.code(), p.name(), p.unit(), p.normalMin(), p.normalMax())).toList());
  }

  /** 诊断模型报来的健康度。 */
  @EventListener
  public void diagnosed(DeviceDiagnosed d) {
    mapper.setHealth(d);
  }

  @Transactional
  DeviceDetail save(Long id, SaveRequest q) {
    LogTarget.set("设备", q.assetNo().strip(), null);
    Device d = id == null ? new Device() : mapper.lock(id);
    if (d == null) throw BizException.notFound();
    if (q.buildingId() == null ? q.floorId() != null || q.roomId() != null
        : assets.place(q.buildingId(), q.floorId(), q.roomId()) == null || (q.floorId() == null && q.roomId() != null)) {
      throw BizException.field("buildingId", "位置对不上，请重新选");
    }
    boolean moved = !Objects.equals(d.buildingId, q.buildingId()) || !Objects.equals(d.floorId, q.floorId())
        || !Objects.equals(d.roomId, q.roomId());
    String assetNo = q.assetNo().strip();
    if (id != null && !assetNo.equals(d.assetNo)) LogTarget.set("设备", assetNo, "原编号：" + d.assetNo);
    d.assetNo = assetNo;
    d.pointCode = blankToNull(q.pointCode());
    d.name = q.name().strip();
    d.category = q.category().name();
    d.model = blankToNull(q.model());
    d.manufacturer = blankToNull(q.manufacturer());
    d.serialNo = blankToNull(q.serialNo());
    d.subsystemId = mapper.subsystemId(q.subsystemCode());
    if (d.subsystemId == null) throw BizException.field("subsystemCode", "没有这个子系统");
    String wrong = controlProblem(q.subsystemCode(), q.category(), q.controllable());
    if (wrong != null) throw BizException.field("controllable", wrong);
    d.buildingId = q.buildingId();
    d.floorId = q.floorId();
    d.roomId = q.roomId();
    d.isKey = q.isKey();
    d.controllable = q.controllable();
    d.commissionedOn = q.commissionedOn();
    checkFree(id, d.assetNo, d.pointCode);
    try {
      if (id == null) mapper.insert(d);
      else mapper.updateById(d);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "assetNo", "资产编号或点位编号已存在");
    }
    mapper.setRatedParams(d.id, q.ratedParams() == null || q.ratedParams().isEmpty() ? null : json.writeValueAsString(q.ratedParams()));
    if (id == null || moved) {
      if (id != null) mapper.closeLocation(d.id);
      mapper.openLocations(List.of(d.id), Auth.user().id());
    }
    return detail(d.id);
  }

  private void checkFree(Long id, String assetNo, String pointCode) {
    if (taken("asset_no", assetNo, id)) throw BizException.field(ErrorCode.DUPLICATE, "assetNo", "资产编号已存在");
    if (pointCode != null && taken("point_code", pointCode, id)) {
      throw BizException.field(ErrorCode.DUPLICATE, "pointCode", "点位编号已存在");
    }
  }

  private boolean taken(String column, String value, Long self) {
    return mapper.selectCount(Wrappers.<Device>query().eq(column, value).ne(self != null, "id", self)) > 0;
  }

  /** 供配电只看不控；储能变流器除外，它要收确认过的充放电计划。 */
  static String controlProblem(String subsystemCode, DeviceCategory category, boolean controllable) {
    return controllable && "POWER".equals(subsystemCode) && category != DeviceCategory.PCS ? "供配电设备只能看，不能远程控制" : null;
  }

  static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }

  /** 以前的事件、工单、读数都留着。测点一起停，网关地址可以给别的设备用。 */
  @Transactional
  void delete(long id) {
    Device d = mapper.lock(id);
    if (d == null) throw BizException.notFound();
    LogTarget.set("设备", d.assetNo, null);
    mapper.deletePointsExcept(id, List.of());
    mapper.closeLocation(id);
    mapper.deleteById(id);
  }

  List<PointConfig> points(long id) {
    if (mapper.selectById(id) == null) throw BizException.notFound();
    return mapper.points(id);
  }

  /** 传来的就是全部测点，没传的停用。 */
  @Transactional
  List<PointConfig> savePoints(long id, List<PointRequest> points) {
    Device d = mapper.lock(id);
    if (d == null) throw BizException.notFound();
    LogTarget.set("设备", d.assetNo, points.size() + " 个测点");
    Set<Long> mine = new HashSet<>(mapper.points(id).stream().map(PointConfig::id).toList());
    Set<String> codes = new HashSet<>();
    List<PointConfig> todo = new ArrayList<>();
    for (int i = 0; i < points.size(); i++) {
      PointRequest p = points.get(i);
      String at = "points[" + i + "].";
      if (p.id() != null && !mine.remove(p.id())) throw new BizException(ErrorCode.VERSION_CONFLICT);
      if (!codes.add(p.code())) throw BizException.field(at + "code", "代码重复");
      BigDecimal scale = p.scale() == null ? BigDecimal.ONE : p.scale();
      if (scale.signum() == 0) throw BizException.field(at + "scale", "倍率不能是 0");
      if (p.normalMin() != null && p.normalMax() != null && p.normalMin().compareTo(p.normalMax()) > 0) {
        throw BizException.field(at + "normalMax", "上限不能小于下限");
      }
      String address = blankToNull(p.sourceAddress());
      if (p.gatewayId() == null && address != null) throw BizException.field(at + "gatewayId", "请选择网关");
      if (p.gatewayId() != null && address == null) throw BizException.field(at + "sourceAddress", "请填地址");
      if (p.gatewayId() != null && mapper.gatewayExists(p.gatewayId()) == 0) throw BizException.field(at + "gatewayId", "没有这个网关");
      todo.add(new PointConfig(p.id(), p.code(), p.name().strip(), blankToNull(p.unit()), p.gatewayId(), address, scale,
          p.sampleSeconds() == null ? 60 : p.sampleSeconds(), p.normalMin(), p.normalMax()));
    }
    mapper.deletePointsExcept(id, todo.stream().map(PointConfig::id).filter(Objects::nonNull).toList());
    mapper.releasePoints(id);
    for (int i = 0; i < todo.size(); i++) {
      try {
        if (todo.get(i).id() == null) mapper.insertPoint(id, todo.get(i));
        else mapper.updatePoint(id, todo.get(i));
      } catch (DuplicateKeyException e) {
        throw BizException.field(ErrorCode.DUPLICATE, "points[" + i + "].sourceAddress", "这个地址已被别的测点使用");
      }
    }
    return mapper.points(id);
  }
}
