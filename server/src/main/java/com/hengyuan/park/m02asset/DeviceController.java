package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m02asset.AssetCodes.DeviceCategory;
import com.hengyuan.park.m02asset.AssetCodes.DisplayStatus;
import com.hengyuan.park.m02asset.DeviceImport.ImportResult;
import com.hengyuan.park.m02asset.DeviceMapper.CategoryStats;
import com.hengyuan.park.m02asset.DeviceMapper.DeviceRow;
import com.hengyuan.park.m02asset.DeviceMapper.Filter;
import com.hengyuan.park.m02asset.DeviceMapper.KeyDevice;
import com.hengyuan.park.m02asset.DeviceMapper.PointConfig;
import com.hengyuan.park.m02asset.DeviceMapper.Stats;
import com.hengyuan.park.m02asset.DeviceService.DeviceDetail;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** 设备台账和测点配置。 */
@RestController
@RequestMapping("/api/v1/devices")
@RequirePermission(value = {Permission.OPS_VIEW, Permission.TWIN_VIEW}, any = true)
class DeviceController {
  private final DeviceService service;
  private final DeviceImport importer;

  DeviceController(DeviceService service, DeviceImport importer) {
    this.service = service;
    this.importer = importer;
  }

  record Category(DeviceCategory category) {}

  record SaveRequest(
      @NotBlank(message = "请填资产编号") @Size(max = 40, message = "资产编号最多 40 个字") String assetNo,
      @Size(max = 40, message = "点位编号最多 40 个字") String pointCode,
      @NotBlank(message = "请填设备名称") @Size(max = 80, message = "名称最多 80 个字") String name,
      @NotNull(message = "请选择类型") DeviceCategory category,
      @Size(max = 80, message = "型号最多 80 个字") String model,
      @Size(max = 80, message = "厂家最多 80 个字") String manufacturer,
      @Size(max = 80, message = "出厂编号最多 80 个字") String serialNo,
      @NotBlank(message = "请选择子系统") String subsystemCode, Long buildingId, Long floorId, Long roomId, boolean isKey,
      boolean controllable, LocalDate commissionedOn,
      @Size(max = 30, message = "铭牌参数最多 30 项") Map<String, Object> ratedParams) {}

  record PointRequest(Long id,
      @NotBlank(message = "请填测点代码") @Pattern(regexp = "[A-Za-z][A-Za-z0-9_]{0,39}", message = "代码用字母、数字和下划线，字母开头") String code,
      @NotBlank(message = "请填测点名称") @Size(max = 40, message = "名称最多 40 个字") String name,
      @Size(max = 16, message = "单位最多 16 个字") String unit, Long gatewayId,
      @Size(max = 200, message = "地址最多 200 个字") String sourceAddress,
      @Digits(integer = 6, fraction = 6, message = "倍率最多 6 位小数") BigDecimal scale,
      @Min(value = 1, message = "采集间隔至少 1 秒") @Max(value = 86400, message = "采集间隔最多 86400 秒") Integer sampleSeconds,
      @Digits(integer = 10, fraction = 4, message = "最多 4 位小数") BigDecimal normalMin,
      @Digits(integer = 10, fraction = 4, message = "最多 4 位小数") BigDecimal normalMax) {}

  record PointsRequest(@NotNull(message = "请填测点") @Size(max = 200, message = "一台设备最多 200 个测点") List<@Valid PointRequest> points) {}

  @GetMapping
  ApiResponse<PageResult<DeviceRow>> list(Filter filter, PageQuery page) {
    return ApiResponse.ok(service.list(filter, page));
  }

  @RequirePermission({Permission.OPS_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M02", value = "导出设备台账")
  @GetMapping("/export")
  void export(Filter filter, @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    ExcelExporter.write(res, "设备台账", List.of(
        new Column<>("资产编号", 22, DeviceRow::assetNo),
        new Column<>("点位编号", 18, DeviceRow::pointCode),
        new Column<>("名称", 26, DeviceRow::name),
        new Column<>("类型", 14, DeviceRow::category),
        new Column<>("子系统", 12, DeviceRow::subsystemName),
        new Column<>("型号", 22, DeviceRow::model),
        new Column<>("楼栋", 16, DeviceRow::buildingName),
        new Column<>("楼层", 8, DeviceRow::floorName),
        new Column<>("房间", 16, DeviceRow::roomName),
        new Column<>("状态", 10, DeviceRow::displayStatus),
        new Column<>("投运日期", 14, DeviceRow::commissionedOn),
        new Column<>("最近维保", 22, DeviceRow::lastMaintainedAt),
        new Column<>("健康度", 10, DeviceRow::healthScore),
        new Column<>("厂家", 20, DeviceRow::manufacturer),
        new Column<>("出厂编号", 20, DeviceRow::serialNo),
        new Column<>("重点设备", 10, d -> d.isKey() ? "是" : "否"),
        new Column<>("可远程控制", 12, d -> d.controllable() ? "是" : "否")),
        p -> service.list(filter, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  @GetMapping("/stats")
  ApiResponse<Stats> stats() {
    return ApiResponse.ok(service.stats());
  }

  /** 每种设备各有多少台。 */
  @GetMapping("/stats/by-category")
  ApiResponse<List<CategoryStats>> statsByCategory() {
    return ApiResponse.ok(service.statsByCategory());
  }

  /** 设备类型下拉框。 */
  @GetMapping("/categories")
  ApiResponse<List<Category>> categories() {
    return ApiResponse.ok(Arrays.stream(DeviceCategory.values()).map(Category::new).toList());
  }

  @GetMapping("/key")
  ApiResponse<List<KeyDevice>> key() {
    return ApiResponse.ok(service.keyDevices());
  }

  @GetMapping("/{id}")
  ApiResponse<DeviceDetail> detail(@PathVariable long id) {
    return ApiResponse.ok(service.detail(id));
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @Idempotent
  @LogAction(module = "M02", value = "新增设备")
  @PostMapping
  ApiResponse<DeviceDetail> create(@Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(null, q));
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @LogAction(module = "M02", value = "修改设备")
  @PutMapping("/{id}")
  ApiResponse<DeviceDetail> update(@PathVariable long id, @Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(id, q));
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @LogAction(module = "M02", value = "停用设备")
  @DeleteMapping("/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    service.delete(id);
    return ApiResponse.ok();
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @GetMapping("/{id}/points")
  ApiResponse<List<PointConfig>> points(@PathVariable long id) {
    return ApiResponse.ok(service.points(id));
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @LogAction(module = "M02", value = "修改测点")
  @PutMapping("/{id}/points")
  ApiResponse<List<PointConfig>> savePoints(@PathVariable long id, @Valid @RequestBody PointsRequest q) {
    return ApiResponse.ok(service.savePoints(id, q.points()));
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @GetMapping("/import-template")
  void template(HttpServletResponse res) throws IOException {
    importer.template(res);
  }

  /** dryRun 只检查。有一行错就整批不写。 */
  @RequirePermission(Permission.SYSTEM_MANAGE)
  @LogAction(module = "M02", value = "导入设备")
  @PostMapping("/import")
  ApiResponse<ImportResult> importFile(@RequestParam MultipartFile file, @RequestParam(defaultValue = "true") boolean dryRun)
      throws IOException {
    if (file.isEmpty()) throw BizException.field("file", "请选择文件");
    return ApiResponse.ok(importer.run(file, dryRun));
  }

}
