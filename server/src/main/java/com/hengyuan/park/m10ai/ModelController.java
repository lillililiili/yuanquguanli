package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PastOrPresent;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/ai/models")
@RequirePermission(Permission.SYSTEM_MANAGE)
class ModelController {
  private final ModelService service;

  ModelController(ModelService service) {
    this.service = service;
  }

  record EvaluationView(Long id, String datasetName, Integer sampleCount, Metric metric, BigDecimal value, boolean percent,
      OffsetDateTime evaluatedAt) {}

  /** 只说有没有密钥，不返回密钥。 */
  record ModelView(Long id, String name, ModelKind kind, String provider, String baseUrl, String modelCode, String version,
      boolean needsKey, boolean hasApiKey, ModelStatus status, OffsetDateTime lastTestedAt, String lastTestError,
      int todayCallCount, EvaluationView evaluation) {}

  /** apiKey：不传表示不改，传空字符串表示删掉。 */
  record SaveRequest(@NotBlank(message = "请输入模型名称") @Size(max = 80, message = "名称最多 80 个字") String name,
      @NotNull(message = "请选择种类") ModelKind kind, @Size(max = 40, message = "提供方最多 40 个字") String provider,
      @Size(max = 300, message = "地址太长") String baseUrl, @Size(max = 100, message = "模型标识最多 100 个字") String modelCode,
      @NotBlank(message = "请输入版本") @Size(max = 40, message = "版本最多 40 个字") String version, Boolean needsKey,
      @Size(max = 500, message = "密钥太长") @Pattern(regexp = "[\\x21-\\x7e]*", message = "密钥不能有空格和中文") String apiKey) {
    @Override
    public String toString() {
      return "SaveRequest[" + name + " " + version + "]"; // 不把密钥带进日志
    }
  }

  record EvaluationRequest(@NotBlank(message = "请输入数据集") @Size(max = 100, message = "数据集名称最多 100 个字") String datasetName,
      @NotNull(message = "请输入样本数") @Min(value = 1, message = "样本数至少 1") Integer sampleCount,
      @NotNull(message = "请选择指标") Metric metric,
      @NotNull(message = "请输入结果") @DecimalMin(value = "0", message = "结果不能小于 0")
      @Digits(integer = 5, fraction = 5, message = "整数最多 5 位，小数最多 5 位") BigDecimal value,
      @NotNull(message = "请选择评测时间") @PastOrPresent(message = "评测时间不能晚于现在") OffsetDateTime evaluatedAt) {}

  @GetMapping
  ApiResponse<PageResult<ModelView>> list(@RequestParam(required = false) ModelKind kind,
      @RequestParam(required = false) ModelStatus status, PageQuery page) {
    return ApiResponse.ok(service.list(kind, status, page));
  }

  /** 和 M01 新增用户不同，返回内容里没有密钥，可以放心防重复；请求内容只存哈希。 */
  @Idempotent
  @LogAction(module = "M10", value = "新增模型")
  @PostMapping
  ApiResponse<ModelView> create(@Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(null, q));
  }

  @LogAction(module = "M10", value = "修改模型")
  @PutMapping("/{id}")
  ApiResponse<ModelView> update(@PathVariable long id, @Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(id, q));
  }

  @LogAction(module = "M10", value = "删除模型")
  @DeleteMapping("/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    service.delete(id);
    return ApiResponse.ok();
  }

  /** 连不通不算接口出错，结果看返回的 status 和 lastTestError。 */
  @LogAction(module = "M10", value = "测试模型")
  @PostMapping("/{id}/test")
  ApiResponse<ModelView> test(@PathVariable long id) {
    return ApiResponse.ok(service.test(id, Auth.user()));
  }

  @LogAction(module = "M10", value = "启用模型")
  @PostMapping("/{id}/enable")
  ApiResponse<ModelView> enable(@PathVariable long id) {
    return ApiResponse.ok(service.enable(id));
  }

  @LogAction(module = "M10", value = "停用模型")
  @PostMapping("/{id}/disable")
  ApiResponse<ModelView> disable(@PathVariable long id) {
    return ApiResponse.ok(service.disable(id));
  }

  @GetMapping("/{id}/evaluations")
  ApiResponse<List<EvaluationView>> evaluations(@PathVariable long id) {
    return ApiResponse.ok(service.evaluations(id));
  }

  @Idempotent
  @LogAction(module = "M10", value = "登记评测")
  @PostMapping("/{id}/evaluations")
  ApiResponse<EvaluationView> evaluate(@PathVariable long id, @Valid @RequestBody EvaluationRequest q) {
    return ApiResponse.ok(service.evaluate(id, q));
  }
}
