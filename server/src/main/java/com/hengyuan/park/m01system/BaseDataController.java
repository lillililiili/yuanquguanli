package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m01system.BaseDataService.Report;
import com.hengyuan.park.m01system.BaseDataService.SheetCount;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** 系统管理里的“基础资料”：楼栋、人员、车位这些清单，用一个 Excel 成批录。 */
@RestController
@RequestMapping("/api/v1/base-data")
@RequirePermission(Permission.SYSTEM_MANAGE)
class BaseDataController {
  private final BaseDataService service;

  BaseDataController(BaseDataService service) {
    this.service = service;
  }

  @GetMapping
  ApiResponse<List<SheetCount>> counts() {
    return ApiResponse.ok(service.counts());
  }

  @LogAction(module = "M01", value = "下载基础资料")
  @GetMapping("/export")
  void export(HttpServletResponse res) throws IOException {
    service.export(res);
  }

  /** dryRun 只检查。有一行错就整批不写。 */
  @LogAction(module = "M01", value = "导入基础资料")
  @PostMapping("/import")
  ApiResponse<Report> importFile(@RequestParam MultipartFile file, @RequestParam(defaultValue = "true") boolean dryRun) {
    if (file.isEmpty()) throw BizException.field("file", "请选择文件");
    return ApiResponse.ok(service.run(file, dryRun));
  }
}
