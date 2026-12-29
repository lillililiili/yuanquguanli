package com.hengyuan.park.m01system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m01system.Entities.OperationLog;
import com.hengyuan.park.m01system.Entities.OperationLogMapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

/** 操作日志。只能看和导出，没有修改和删除的接口。 */
@RestController
@RequestMapping("/api/v1/operation-logs")
@RequirePermission(Permission.SYSTEM_MANAGE)
class OperationLogController {
  private static final Map<String, String> SORTABLE = Map.of("createdAt", "created_at");
  private final OperationLogMapper mapper;

  OperationLogController(OperationLogMapper mapper) {
    this.mapper = mapper;
  }

  record LogView(Long id, OffsetDateTime createdAt, String username, String realName, LogModule module, String action,
      String targetType, String targetNo, String detail, String clientIp, boolean succeeded, String succeededText) {}

  record ModuleOption(String code, String name) {}

  /** 包含 startAt，不包含 endAt。 */
  record Filter(String keyword, LogModule module, Boolean succeeded,
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime startAt,
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime endAt) {}

  @GetMapping
  ApiResponse<PageResult<LogView>> list(Filter f, PageQuery page) {
    return ApiResponse.ok(find(f, page, null));
  }

  @GetMapping("/modules")
  ApiResponse<List<ModuleOption>> modules() {
    return ApiResponse.ok(Arrays.stream(LogModule.values()).map(m -> new ModuleOption(m.name(), m.text())).toList());
  }

  @RequirePermission({Permission.SYSTEM_MANAGE, Permission.DATA_EXPORT})
  @LogAction(module = "M01", value = "导出操作日志")
  @GetMapping("/export")
  void export(Filter f, @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    // 导出时别人还在操作，先定住最后一条，翻页才不会重复
    Long last = mapper.lastId();
    ExcelExporter.write(res, "操作日志", List.of(
        new Column<>("时间", 22, LogView::createdAt),
        new Column<>("账号", 16, LogView::username),
        new Column<>("姓名", 14, LogView::realName),
        new Column<>("模块", 14, LogView::module),
        new Column<>("操作", 18, LogView::action),
        new Column<>("对象", 24, LogView::targetNo),
        new Column<>("说明", 40, LogView::detail),
        new Column<>("来源 IP", 18, LogView::clientIp),
        new Column<>("结果", 10, LogView::succeededText)),
        p -> find(f, new PageQuery(p, PageQuery.MAX_SIZE, sort), last));
  }

  private PageResult<LogView> find(Filter f, PageQuery q, Long lastId) {
    Page<OperationLog> page = q.toPage(SORTABLE, "-createdAt");
    String keyword = f.keyword() == null ? "" : f.keyword().strip();
    mapper.selectPage(page, Wrappers.<OperationLog>query()
        .eq(f.module() != null, "module", f.module() == null ? null : f.module().name())
        .eq(f.succeeded() != null, "succeeded", f.succeeded())
        .ge(f.startAt() != null, "created_at", f.startAt())
        .lt(f.endAt() != null, "created_at", f.endAt())
        .le(lastId != null, "id", lastId)
        .apply(!keyword.isEmpty(), "position(lower({0}) in lower(concat_ws(' ', username_snapshot, real_name_snapshot, "
            + "action, target_no, detail))) > 0", keyword));
    return PageResult.of(page, l -> new LogView(l.id, l.createdAt, l.usernameSnapshot, l.realNameSnapshot,
        LogModule.valueOf(l.module), l.action, l.targetType, l.targetNo, l.detail, l.clientIp, l.succeeded,
        l.succeeded ? "成功" : "失败"));
  }
}
