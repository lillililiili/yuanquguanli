package com.hengyuan.park.m06energy;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.DeviceBrief;
import com.hengyuan.park.common.contract.AssetDirectory.Place;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m06energy.EnergyTypes.Category;
import com.hengyuan.park.m06energy.EnergyTypes.Scope;
import com.hengyuan.park.m06energy.Tables.CarbonFactor;
import com.hengyuan.park.m06energy.Tables.CarbonTarget;
import com.hengyuan.park.m06energy.Tables.FactorMapper;
import com.hengyuan.park.m06energy.Tables.LimitMapper;
import com.hengyuan.park.m06energy.Tables.LoadLimit;
import com.hengyuan.park.m06energy.Tables.Meter;
import com.hengyuan.park.m06energy.Tables.MeterMapper;
import com.hengyuan.park.m06energy.Tables.PointRow;
import com.hengyuan.park.m06energy.Tables.TargetMapper;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 能源参数：负荷上限、碳排放因子、碳排放目标、电表。前三项只增不改，过去的统计不重算。 */
@Service
class ParameterService {
  static final String ELECTRICITY = "ELECTRICITY";
  /** 10 kV 园区到不了 10 万 kW，超过的多半是多打了 0。 */
  private static final String LIMIT_RANGE = "要在 1 到 99999 kW 之间，最多 3 位小数";
  private static final Map<String, String> SORTABLE = Map.of("meterNo", "meter_no", "createdAt", "created_at");

  private final LimitMapper limits;
  private final FactorMapper factors;
  private final TargetMapper targets;
  private final MeterMapper meters;
  private final AssetDirectory assets;
  private final UserDirectory users;

  ParameterService(LimitMapper limits, FactorMapper factors, TargetMapper targets, MeterMapper meters,
      AssetDirectory assets, UserDirectory users) {
    this.limits = limits;
    this.factors = factors;
    this.targets = targets;
    this.meters = meters;
    this.assets = assets;
    this.users = users;
  }

  record LimitView(Long id, BigDecimal limitKw, OffsetDateTime validFrom, String setByName, OffsetDateTime voidedAt, String voidedByName) {}

  record LimitRequest(@NotNull(message = "请填负荷上限") @DecimalMin(value = "1", message = LIMIT_RANGE)
      @DecimalMax(value = "99999", message = LIMIT_RANGE) @Digits(integer = 5, fraction = 3, message = LIMIT_RANGE) BigDecimal limitKw, OffsetDateTime validFrom) {}

  record FactorView(Long id, String energyType, BigDecimal factor, LocalDate validFrom, String source) {}

  record FactorRequest(@Pattern(regexp = ELECTRICITY, message = "现在只支持电") String energyType,
      @NotNull(message = "请填碳排放因子") @DecimalMin(value = "0", message = "不能小于 0")
      @Digits(integer = 3, fraction = 5, message = "最多 5 位小数") BigDecimal factor,
      @NotNull(message = "请填生效日期") LocalDate validFrom,
      @NotBlank(message = "请填来源") @Size(max = 120, message = "最多 120 个字") String source) {}

  record TargetView(Long id, String period, BigDecimal targetT) {}

  record TargetRequest(@NotNull(message = "请选月份") @Pattern(regexp = "20\\d\\d(-(0[1-9]|1[0-2]))?", message = "格式不对") String period,
      @NotNull(message = "请填目标") @DecimalMin(value = "0", inclusive = false, message = "要大于 0")
      @Digits(integer = 9, fraction = 3, message = "最多 3 位小数") BigDecimal targetT) {}

  record MeterView(Long id, String meterNo, String name, Long deviceId, String deviceName, Long pointId, Long parentMeterId,
      String parentMeterName, Scope scope, Category category, Long buildingId, String buildingName, Long floorId,
      String floorName, BigDecimal ratio) {}

  record MeterRequest(@NotBlank(message = "请填电表编号") @Size(max = 40, message = "最多 40 个字") String meterNo,
      @NotBlank(message = "请填名称") @Size(max = 80, message = "最多 80 个字") String name,
      @NotNull(message = "请选测点") Long pointId, Long parentMeterId, @NotNull(message = "请选范围") Scope scope,
      Category category, Long buildingId, Long floorId,
      @NotNull(message = "请填倍率") @DecimalMin(value = "0", inclusive = false, message = "要大于 0")
      @Digits(integer = 8, fraction = 2, message = "最多 2 位小数") BigDecimal ratio) {}

  // ———— 负荷上限 ————

  List<LimitView> limits() {
    return limits.selectList(Wrappers.<LoadLimit>query().orderByDesc("valid_from")).stream().map(this::view).toList();
  }

  private LimitView view(LoadLimit l) {
    return new LimitView(l.id, l.limitKw, l.validFrom, name(l.setBy), l.voidedAt, name(l.voidedBy));
  }

  private String name(Long userId) {
    var u = userId == null ? null : users.find(userId);
    return u == null ? null : u.realName();
  }

  @Transactional
  LimitView addLimit(LimitRequest q) {
    OffsetDateTime now = OffsetDateTime.now();
    if (q.validFrom() != null && q.validFrom().isBefore(now.minusMinutes(1))) {
      throw BizException.field("validFrom", "不能早于现在");
    }
    LoadLimit l = new LoadLimit();
    l.limitKw = q.limitKw();
    l.validFrom = q.validFrom() == null ? now : q.validFrom();
    l.setBy = Auth.user().id();
    try {
      limits.insert(l);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "validFrom", "这个时间已经设过上限");
    }
    LogTarget.set("负荷上限", plain(l.limitKw) + " kW", null);
    return view(l);
  }

  /** 填错的作废。从现在起不再用它，改用它之前那条；以前按它算的不变。 */
  @Transactional
  LimitView voidLimit(long id) {
    limits.queue();
    LoadLimit l = limits.selectById(id);
    if (l == null) throw BizException.notFound();
    LogTarget.set("负荷上限", plain(l.limitKw) + " kW", null);
    if (l.voidedAt != null) throw new BizException(ErrorCode.WRONG_STATUS, "这条已经作废了，请刷新");
    OffsetDateTime now = OffsetDateTime.now();
    if (!l.validFrom.isAfter(now) && limits.selectCount(Wrappers.<LoadLimit>query().ne("id", id).isNull("voided_at").le("valid_from", now)) == 0) {
      throw new BizException(ErrorCode.WRONG_STATUS, "只剩这一条在用，请先设新的上限再作废它");
    }
    l.voidedAt = now;
    l.voidedBy = Auth.user().id();
    limits.updateById(l);
    return view(l);
  }

  // ———— 碳排放 ————

  List<FactorView> factors() {
    return factors.selectList(Wrappers.<CarbonFactor>query().orderByDesc("valid_from")).stream()
        .map(ParameterService::view).toList();
  }

  private static FactorView view(CarbonFactor f) {
    return new FactorView(f.id, f.energyType, f.factor, f.validFrom, f.source);
  }

  @Transactional
  FactorView addFactor(FactorRequest q) {
    if (q.validFrom().isBefore(EnergyService.today())) throw BizException.field("validFrom", "不能早于今天");
    CarbonFactor f = new CarbonFactor();
    f.energyType = ELECTRICITY;
    f.factor = q.factor();
    f.validFrom = q.validFrom();
    f.source = q.source().strip();
    try {
      factors.insert(f);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "validFrom", "这一天已经设过因子");
    }
    LogTarget.set("碳排放因子", plain(f.factor), "生效日期：" + f.validFrom);
    return view(f);
  }

  List<TargetView> targets() {
    return targets.selectList(Wrappers.<CarbonTarget>query().orderByDesc("period")).stream()
        .map(t -> new TargetView(t.id, t.period, t.targetT)).toList();
  }

  /** 同一个月再设一次就是改目标。 */
  @Transactional
  TargetView setTarget(TargetRequest q) {
    CarbonTarget t = targets.selectOne(Wrappers.<CarbonTarget>query().eq("period", q.period()).last("FOR UPDATE"));
    boolean isNew = t == null;
    if (isNew) t = new CarbonTarget();
    LogTarget.set("碳排放目标", q.period(), isNew ? null : "原目标：" + plain(t.targetT) + " t");
    t.period = q.period();
    t.targetT = q.targetT();
    t.setBy = Auth.user().id();
    if (isNew) targets.insert(t);
    else targets.updateById(t);
    return new TargetView(t.id, t.period, t.targetT);
  }

  // ———— 电表 ————

  PageResult<MeterView> meters(String keyword, Scope scope, PageQuery q) {
    Page<Meter> page = q.toPage(SORTABLE, "meterNo");
    String k = keyword == null ? "" : keyword.strip();
    meters.selectPage(page, Wrappers.<Meter>query().eq(scope != null, "scope", scope)
        .apply(!k.isEmpty(), "position(lower({0}) in lower(meter_no || ' ' || name)) > 0", k));
    return PageResult.of(page, this::view);
  }

  List<PointRow> points(String keyword, Long meterId) {
    return meters.points(keyword == null ? "" : keyword.strip(), meterId == null ? -1 : meterId);
  }

  private MeterView view(Meter m) {
    DeviceBrief d = assets.device(m.deviceId);
    Meter parent = m.parentMeterId == null ? null : meters.selectById(m.parentMeterId);
    Place p = m.buildingId == null ? null : assets.place(m.buildingId, m.floorId, null);
    return new MeterView(m.id, m.meterNo, m.name, m.deviceId, d == null ? null : d.name(), m.pointId, m.parentMeterId,
        parent == null ? null : parent.name, m.scope, m.category, m.buildingId, p == null ? null : p.buildingName(),
        m.floorId, p == null ? null : p.floorName(), m.ratio);
  }

  @Transactional
  MeterView saveMeter(Long id, MeterRequest q) {
    Meter m = id == null ? new Meter() : meters.selectById(id);
    if (m == null) throw BizException.notFound();
    LogTarget.set("电表", q.meterNo().strip(), null);
    if (q.scope() == Scope.CATEGORY && q.category() == null) throw BizException.field("category", "分项电表要选分项");
    if ((q.scope() == Scope.BUILDING || q.scope() == Scope.FLOOR) && q.buildingId() == null) {
      throw BizException.field("buildingId", "请选楼栋");
    }
    if (q.scope() == Scope.FLOOR && q.floorId() == null) throw BizException.field("floorId", "请选楼层");
    if (q.scope() != Scope.PARK && q.buildingId() != null && assets.place(q.buildingId(), q.floorId(), null) == null) {
      throw BizException.field("floorId", "楼栋和楼层对不上");
    }
    PointRow point = meters.point(q.pointId());
    if (point == null) throw BizException.field("pointId", "测点不存在");
    if (q.parentMeterId() != null) {
      if (meters.selectById(q.parentMeterId()) == null) throw BizException.field("parentMeterId", "上级电表不存在");
      if (id != null && meters.selfAndAncestors(q.parentMeterId()).contains(id)) {
        throw BizException.field("parentMeterId", "不能挂到自己或下级电表下面");
      }
    }
    boolean park = q.scope() == Scope.PARK;
    m.meterNo = q.meterNo().strip();
    m.name = q.name().strip();
    m.pointId = point.pointId();
    m.deviceId = point.deviceId();
    m.parentMeterId = q.parentMeterId();
    m.scope = q.scope();
    m.category = q.scope() == Scope.CATEGORY ? q.category() : null;
    m.buildingId = park ? null : q.buildingId();
    m.floorId = park || q.scope() == Scope.BUILDING ? null : q.floorId();
    m.ratio = q.ratio();
    try {
      if (id == null) meters.insert(m);
      else meters.updateById(m);
    } catch (DuplicateKeyException e) {
      if (String.valueOf(e.getMessage()).contains("uk_energy_meters_point_id")) {
        throw BizException.field(ErrorCode.DUPLICATE, "pointId", "这个测点已经给别的电表用了");
      }
      throw BizException.field(ErrorCode.DUPLICATE, "meterNo", "电表编号已存在");
    }
    return view(m);
  }

  @Transactional
  void deleteMeter(long id) {
    Meter m = meters.selectOne(Wrappers.<Meter>query().eq("id", id).last("FOR UPDATE"));
    if (m == null) throw BizException.notFound();
    LogTarget.set("电表", m.meterNo, null);
    if (meters.selectCount(Wrappers.<Meter>query().eq("parent_meter_id", id)) > 0) {
      throw new BizException(ErrorCode.WRONG_STATUS, "还有下级电表，先移走再删");
    }
    meters.deleteById(id);
  }

  private static String plain(BigDecimal v) {
    return v.stripTrailingZeros().toPlainString();
  }
}
