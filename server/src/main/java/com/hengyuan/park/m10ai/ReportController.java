package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.io.IOException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

/** 日报。同一天可以生成几次，每次存一个新版本。 */
@RestController
@RequestMapping("/api/v1/reports")
@RequirePermission(Permission.HOME_VIEW)
class ReportController {
  private final ReportService service;

  ReportController(ReportService service) {
    this.service = service;
  }

  /** value 是数字、文字或 null（没有数据）。用列表是为了存库后次序不乱。 */
  record Item(String name, Object value) {}

  record Section(String need, String title, OffsetDateTime dataAt, String path, List<Item> data) {}

  /** summary 由大模型写，没配置模型或没写成时为空。incomplete 表示有的模块没取到数。 */
  record Content(String summary, String modelName, boolean incomplete, List<Section> sections) {}

  record ReportView(Long id, ReportType type, LocalDate reportDate, int version, Content content, OffsetDateTime dataUntil,
      String createdByName, OffsetDateTime createdAt) {}

  record CreateRequest(@NotNull(message = "请选择类型") ReportType type, @NotNull(message = "请选择日期") LocalDate reportDate) {}

  @GetMapping
  ApiResponse<PageResult<ReportView>> list(@RequestParam(required = false) ReportType type,
      @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate reportDate, PageQuery page) {
    return ApiResponse.ok(service.list(type, reportDate, page, Auth.user()));
  }

  @Idempotent
  @LogAction(module = "M10", value = "生成日报")
  @PostMapping
  ApiResponse<ReportView> create(@Valid @RequestBody CreateRequest q) {
    return ApiResponse.ok(service.create(q.type(), q.reportDate(), Auth.user()));
  }

  record Line(String section, String name, Object value, OffsetDateTime dataAt) {}

  @RequirePermission({Permission.HOME_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M10", value = "导出日报")
  @GetMapping("/{id}/export")
  void export(@PathVariable long id, HttpServletResponse res) throws IOException {
    ReportView r = service.get(id, Auth.user());
    List<Line> lines = service.lines(r);
    ExcelExporter.write(res, r.type().text() + r.reportDate(), List.of(
        new Column<>("内容", 20, Line::section),
        new Column<>("项目", 28, Line::name),
        new Column<>("数值", 40, Line::value),
        new Column<>("数据时间", 22, Line::dataAt)),
        p -> new PageResult<>(p == 1 ? lines : List.of(), lines.size(), p, PageQuery.MAX_SIZE));
  }
}
