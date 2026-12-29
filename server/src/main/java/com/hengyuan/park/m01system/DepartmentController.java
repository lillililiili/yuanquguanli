package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.web.bind.annotation.*;

/** 部门。也是 G00 的样板：别的模块写列表、新增、导出时照着它写。 */
@RestController
@RequestMapping("/api/v1/departments")
@RequirePermission(Permission.SYSTEM_MANAGE)
class DepartmentController {
  private final DepartmentService service;

  DepartmentController(DepartmentService service) {
    this.service = service;
  }

  record DepartmentView(Long id, String name, Long parentId, String parentName, Integer sortNo, int userCount,
      OffsetDateTime createdAt) {}

  record Option(Long id, String name, Long parentId) {}

  record SaveRequest(@NotBlank(message = "请输入部门名称") @Size(max = 60, message = "名称最多 60 个字") String name,
      Long parentId, @Min(value = 0, message = "排序号不能小于 0") @Max(value = 9999, message = "排序号最大 9999") Integer sortNo) {}

  @GetMapping
  ApiResponse<PageResult<DepartmentView>> list(@RequestParam(required = false) String keyword, PageQuery page) {
    return ApiResponse.ok(service.list(keyword, page));
  }

  @RequirePermission({Permission.SYSTEM_MANAGE, Permission.DATA_EXPORT})
  @LogAction(module = "M01", value = "导出部门")
  @GetMapping("/export")
  void export(@RequestParam(required = false) String keyword, @RequestParam(required = false) String sort,
      HttpServletResponse res) throws IOException {
    ExcelExporter.write(res, "部门", List.of(
        new Column<>("部门名称", 24, DepartmentView::name),
        new Column<>("上级部门", 24, DepartmentView::parentName),
        new Column<>("排序号", 10, DepartmentView::sortNo),
        new Column<>("人数", 10, DepartmentView::userCount),
        new Column<>("创建时间", 22, DepartmentView::createdAt)),
        p -> service.list(keyword, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  /** 给下拉框用，全量，不分页。 */
  @LoginOnly
  @GetMapping("/options")
  ApiResponse<List<Option>> options() {
    return ApiResponse.ok(service.options());
  }

  @Idempotent
  @LogAction(module = "M01", value = "新增部门")
  @PostMapping
  ApiResponse<DepartmentView> create(@Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(null, q));
  }

  @LogAction(module = "M01", value = "修改部门")
  @PutMapping("/{id}")
  ApiResponse<DepartmentView> update(@PathVariable long id, @Valid @RequestBody SaveRequest q) {
    return ApiResponse.ok(service.save(id, q));
  }

  @LogAction(module = "M01", value = "删除部门")
  @DeleteMapping("/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    service.delete(id);
    return ApiResponse.ok();
  }
}
