package com.hengyuan.park.m09access;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m09access.AccessMapper.FoundPerson;
import com.hengyuan.park.m09access.AccessMapper.FoundVehicle;
import com.hengyuan.park.m09access.AccessMapper.Forecast;
import com.hengyuan.park.m09access.AccessMapper.Gate;
import com.hengyuan.park.m09access.AccessMapper.Hour;
import com.hengyuan.park.m09access.AccessMapper.RecordFilter;
import com.hengyuan.park.m09access.AccessMapper.RecordView;
import com.hengyuan.park.m09access.AccessMapper.SpaceView;
import com.hengyuan.park.m09access.Codes.Direction;
import com.hengyuan.park.m09access.Codes.Result;
import com.hengyuan.park.m09access.Codes.SpaceStatus;
import com.hengyuan.park.m09access.Codes.SubjectType;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 通行统计、记录、检索、车位。 */
@RestController
@RequestMapping("/api/v1")
@RequirePermission(Permission.ACCESS_VIEW)
class AccessController {
  private final AccessService service;

  AccessController(AccessService service) {
    this.service = service;
  }

  record Summary(Long peopleInPark, Long employeeInPark, Long visitorInPark, Integer peopleInCount, Integer peopleOutCount,
      int visitorTodayCount, int bookingPendingCount, Integer carsInPark, Integer carInCount, Integer carOutCount,
      Integer carsWithoutSpace, Integer spaceTotal, Integer spaceFree, Integer chargerTotal, Integer chargerFree,
      OffsetDateTime dataAt) {}

  record Hourly(List<Hour> items, List<Forecast> leaveForecast) {}

  record SearchResult(List<FoundPerson> people, List<FoundVehicle> vehicles) {}

  record ManualRequest(Long bookingId, @NotNull(message = "请选择人员还是车辆") SubjectType subjectType,
      @NotNull(message = "请选择入园还是离园") Direction direction, @NotNull(message = "请选择出入口") Long gateId, String plateNo,
      @NotNull(message = "请选择时间") OffsetDateTime passedAt,
      @NotBlank(message = "请填写原因") @Size(max = 200, message = "原因最多 200 个字") String reason) {}

  @RequirePermission(value = {Permission.ACCESS_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/access/summary")
  ApiResponse<Summary> summary() {
    return ApiResponse.ok(service.summary());
  }

  @GetMapping("/access/hourly")
  ApiResponse<Hourly> hourly(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      @RequestParam(defaultValue = "PERSON") SubjectType subjectType) {
    return ApiResponse.ok(service.hourly(date, subjectType));
  }

  @GetMapping("/access/gates")
  ApiResponse<List<Gate>> gates() {
    return ApiResponse.ok(service.gates());
  }

  @GetMapping("/access/records")
  ApiResponse<PageResult<RecordView>> records(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) Long gateId, @RequestParam(required = false) Direction direction,
      @RequestParam(required = false) SubjectType subjectType, @RequestParam(required = false) List<Result> result,
      @RequestParam(required = false) Boolean visitorOnly, @RequestParam(required = false) Long personId,
      @RequestParam(required = false) Long bookingId, @RequestParam(required = false) String plateNo,
      @RequestParam(required = false) OffsetDateTime startAt, @RequestParam(required = false) OffsetDateTime endAt, PageQuery page) {
    return ApiResponse.ok(service.records(service.filter(keyword, gateId, direction, subjectType, result, visitorOnly, personId,
        bookingId, plateNo, startAt, endAt), page));
  }

  @RequirePermission({Permission.ACCESS_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M09", value = "导出通行记录")
  @GetMapping("/access/records/export")
  void export(@RequestParam(required = false) String keyword, @RequestParam(required = false) Long gateId,
      @RequestParam(required = false) Direction direction, @RequestParam(required = false) SubjectType subjectType,
      @RequestParam(required = false) List<Result> result, @RequestParam(required = false) Boolean visitorOnly,
      @RequestParam(required = false) Long personId, @RequestParam(required = false) Long bookingId,
      @RequestParam(required = false) String plateNo, @RequestParam(required = false) OffsetDateTime startAt,
      @RequestParam(required = false) OffsetDateTime endAt, @RequestParam(required = false) String sort,
      HttpServletResponse res) throws IOException {
    RecordFilter f = service.filter(keyword, gateId, direction, subjectType, result, visitorOnly, personId, bookingId, plateNo,
        startAt, endAt);
    ExcelExporter.write(res, "通行记录", List.of(
        new Column<>("时间", 22, RecordView::passedAt),
        new Column<>("出入口", 22, RecordView::gateName),
        new Column<>("方向", 8, RecordView::direction),
        new Column<>("对象", 8, RecordView::subjectType),
        new Column<>("姓名", 12, RecordView::name),
        new Column<>("部门或单位", 24, RecordView::departmentName),
        new Column<>("车牌", 14, RecordView::plateNo),
        new Column<>("方式", 18, RecordView::method),
        new Column<>("车位", 12, RecordView::spaceNo),
        new Column<>("结果", 8, RecordView::result),
        new Column<>("拒绝或告警原因", 24, RecordView::denyReason),
        new Column<>("补登记人", 12, RecordView::manualByName),
        new Column<>("补登记原因", 30, RecordView::manualReason)),
        p -> service.records(f, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  @Idempotent
  @LogAction(module = "M09", value = "补登记通行")
  @PostMapping("/access/records/manual")
  ApiResponse<RecordView> manual(@Valid @RequestBody ManualRequest q, @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.manual(q, key));
  }

  @GetMapping("/parking/spaces")
  ApiResponse<List<SpaceView>> spaces(@RequestParam(required = false) String zone,
      @RequestParam(required = false) SpaceStatus status) {
    return ApiResponse.ok(service.spaces(zone, status));
  }

  @GetMapping("/access/search")
  ApiResponse<SearchResult> search(@RequestParam String keyword) {
    return ApiResponse.ok(service.search(keyword));
  }
}
