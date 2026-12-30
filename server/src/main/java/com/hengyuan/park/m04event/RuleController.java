package com.hengyuan.park.m04event;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m04event.Enums.*;
import com.hengyuan.park.m04event.Tables.PointOption;
import com.hengyuan.park.m04event.Tables.Rule;
import com.hengyuan.park.m04event.Tables.RuleMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

/** 告警规则。改了只影响以后的事件，旧事件存着当时的阈值。 */
@RestController
@RequestMapping("/api/v1/event-rules")
@RequirePermission(Permission.SYSTEM_MANAGE)
class RuleController {
  private static final Map<String, String> SORTABLE = Map.of("name", "name", "createdAt", "created_at");
  private final RuleMapper mapper;
  private final AssetDirectory assets;
  private final JsonMapper json;
  private final RuleEngine engine;

  RuleController(RuleMapper mapper, AssetDirectory assets, JsonMapper json, RuleEngine engine) {
    this.mapper = mapper;
    this.assets = assets;
    this.json = json;
    this.engine = engine;
  }

  /** 哪种设备的哪个测点，比阈值怎样。deviceId 填了就只管这一台。 */
  record Condition(@NotBlank(message = "请选测点") @Size(max = 40, message = "测点编码最多 40 个字") String pointCode,
      @NotNull(message = "请选比较方式") Operator operator, @NotNull(message = "请填阈值") BigDecimal threshold,
      @Size(max = 16, message = "单位最多 16 个字") String unit, String deviceCategory, Long deviceId) {}

  record RuleView(Long id, String name, Category category, Level level, Condition condition, String deviceName,
      int durationSeconds, boolean enabled, int version) {}

  record SaveRequest(@NotBlank(message = "请填规则名称") @Size(max = 80, message = "名称最多 80 个字") String name,
      @NotNull(message = "请选类别") Category category, @NotNull(message = "请选等级") Level level,
      @NotNull(message = "请填触发条件") @Valid Condition condition,
      @NotNull(message = "请填持续时间") @Min(value = 0, message = "持续时间不能小于 0") @Max(value = 86400, message = "持续时间最长一天") Integer durationSeconds,
      @NotNull(message = "请选是否启用") Boolean enabled, Integer version) {}

  @GetMapping
  ApiResponse<PageResult<RuleView>> list(PageQuery q) {
    Page<Rule> page = q.toPage(SORTABLE, "-createdAt");
    mapper.selectPage(page, Wrappers.query());
    return ApiResponse.ok(PageResult.of(page, this::view));
  }

  @GetMapping("/points")
  ApiResponse<List<PointOption>> points() {
    return ApiResponse.ok(mapper.points());
  }

  private RuleView view(Rule r) {
    Condition c = json.readValue(r.condition, Condition.class);
    AssetDirectory.DeviceBrief d = c.deviceId() == null ? null : assets.device(c.deviceId());
    return new RuleView(r.id, r.name, r.category, r.level, c, d == null ? null : d.name(), r.durationSeconds, r.enabled, r.version);
  }

  @Idempotent
  @LogAction(module = "M04", value = "新增告警规则")
  @PostMapping
  ApiResponse<RuleView> create(@Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(save(new Rule(), q));
  }

  @LogAction(module = "M04", value = "修改告警规则")
  @PutMapping("/{id}")
  ApiResponse<RuleView> update(@PathVariable long id, @Valid @RequestBody SaveRequest q) {
    Rule r = mapper.selectById(id);
    if (r == null) throw BizException.notFound();
    if (!r.version.equals(q.version())) throw new BizException(ErrorCode.VERSION_CONFLICT);
    return ApiResponse.ok(save(r, q));
  }

  private RuleView save(Rule r, SaveRequest q) {
    if (q.condition().deviceId() != null && assets.device(q.condition().deviceId()) == null) {
      throw BizException.field("condition.deviceId", "没有这台设备");
    }
    Condition old = r.id == null ? null : json.readValue(r.condition, Condition.class);
    Condition now = q.condition();
    r.name = q.name().strip();
    r.category = q.category();
    r.level = q.level();
    r.condition = json.writeValueAsString(q.condition());
    r.durationSeconds = q.durationSeconds();
    r.enabled = q.enabled();
    LogTarget.set("告警规则", r.name, null);
    try {
      if (r.id == null) {
        r.version = 1;
        mapper.insert(r);
      } else if (mapper.updateById(r) == 0) throw new BizException(ErrorCode.VERSION_CONFLICT);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "name", "已有同名规则");
    }
    if (old != null && !(old.pointCode().equals(now.pointCode()) && Objects.equals(old.deviceId(), now.deviceId())
        && Objects.equals(old.deviceCategory(), now.deviceCategory()))) engine.moved(r.id);
    return view(r);
  }

  @LogAction(module = "M04", value = "删除告警规则")
  @DeleteMapping("/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    Rule r = mapper.selectById(id);
    if (r == null) throw BizException.notFound();
    LogTarget.set("告警规则", r.name, null);
    mapper.deleteById(id);
    return ApiResponse.ok();
  }
}
