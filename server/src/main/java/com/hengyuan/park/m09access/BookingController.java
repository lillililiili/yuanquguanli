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
import com.hengyuan.park.m09access.AccessMapper.BookingFilter;
import com.hengyuan.park.m09access.Codes.BookingStatus;
import com.hengyuan.park.m09access.Codes.ParkingStatus;
import com.hengyuan.park.m09access.Codes.PermitStatus;
import com.hengyuan.park.m09access.Codes.VehicleStatus;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 访客预约。 */
@RestController
@RequestMapping("/api/v1/visitor-bookings")
@RequirePermission(Permission.ACCESS_VIEW)
class BookingController {
  private final BookingService service;

  BookingController(BookingService service) {
    this.service = service;
  }

  /** qrCodeUrl 只在审批通过和重发时有。 */
  record BookingView(Long id, String bookingNo, String visitorName, String visitorPhoneMasked, String company, Long hostUserId,
      String hostName, String reason, String plateNo, OffsetDateTime visitStart, OffsetDateTime visitEnd, BookingStatus status,
      String rejectReason, PermitStatus permitStatus, ParkingStatus parkingStatus, String spaceNo, OffsetDateTime arrivedAt,
      OffsetDateTime leftAt, boolean vehicleInPark, VehicleStatus vehicleStatus, List<String> allowedActions, String qrCodeUrl) {}

  record Host(Long id, String name, String departmentName) {}

  record CreateRequest(@NotBlank(message = "请输入访客姓名") @Size(max = 40, message = "姓名最多 40 个字") String visitorName,
      @NotBlank(message = "请输入手机号") @Pattern(regexp = "1[3-9]\\d{9}|", message = "手机号要 11 位数字") String visitorPhone,
      @Size(max = 100, message = "单位最多 100 个字") String company,
      @NotNull(message = "请选择受访人") Long hostUserId,
      @NotBlank(message = "请输入来访事由") @Size(max = 200, message = "事由最多 200 个字") String reason, String plateNo,
      @NotNull(message = "请选择到访时间") OffsetDateTime visitStart, @NotNull(message = "请选择离开时间") OffsetDateTime visitEnd) {}

  record ApproveRequest(boolean needParking) {}

  record RejectRequest(@NotBlank(message = "请填写拒绝原因") @Size(max = 200, message = "原因最多 200 个字") String reason) {}

  @GetMapping
  ApiResponse<PageResult<BookingView>> list(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) BookingStatus status, @RequestParam(required = false) OffsetDateTime startAt,
      @RequestParam(required = false) OffsetDateTime endAt, PageQuery page) {
    return ApiResponse.ok(service.list(BookingService.filter(keyword, status, startAt, endAt), page));
  }

  @GetMapping("/counts")
  ApiResponse<Map<String, Object>> counts(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) OffsetDateTime startAt, @RequestParam(required = false) OffsetDateTime endAt) {
    return ApiResponse.ok(service.counts(BookingService.filter(keyword, null, startAt, endAt)));
  }

  @RequirePermission({Permission.ACCESS_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M09", value = "导出访客预约")
  @GetMapping("/export")
  void export(@RequestParam(required = false) String keyword, @RequestParam(required = false) BookingStatus status,
      @RequestParam(required = false) OffsetDateTime startAt, @RequestParam(required = false) OffsetDateTime endAt,
      @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    BookingFilter f = BookingService.filter(keyword, status, startAt, endAt);
    ExcelExporter.write(res, "访客预约", List.of(
        new Column<>("预约编号", 20, BookingView::bookingNo),
        new Column<>("到访时间", 22, BookingView::visitStart),
        new Column<>("离开时间", 22, BookingView::visitEnd),
        new Column<>("访客", 12, BookingView::visitorName),
        new Column<>("手机号", 16, BookingView::visitorPhoneMasked),
        new Column<>("单位", 24, BookingView::company),
        new Column<>("受访人", 12, BookingView::hostName),
        new Column<>("事由", 30, BookingView::reason),
        new Column<>("车牌", 14, BookingView::plateNo),
        new Column<>("车辆状态", 10, BookingView::vehicleStatus),
        new Column<>("状态", 10, BookingView::status),
        new Column<>("拒绝原因", 24, BookingView::rejectReason),
        new Column<>("临时权限", 10, BookingView::permitStatus),
        new Column<>("车位", 12, BookingView::spaceNo),
        new Column<>("实际入园", 22, BookingView::arrivedAt),
        new Column<>("实际离园", 22, BookingView::leftAt)),
        p -> service.list(f, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  @GetMapping("/hosts")
  ApiResponse<List<Host>> hosts() {
    return ApiResponse.ok(service.hosts().stream().map(u -> new Host(u.id(), u.realName(), u.departmentName())).toList());
  }

  @GetMapping("/{id}")
  ApiResponse<BookingView> get(@PathVariable long id) {
    return ApiResponse.ok(service.get(id));
  }

  @Idempotent
  @LogAction(module = "M09", value = "新增访客预约")
  @PostMapping
  ApiResponse<BookingView> create(@Valid @RequestBody CreateRequest q, @RequestHeader("Idempotency-Key") String key) {
    return ApiResponse.ok(service.create(q, key));
  }

  @RequirePermission({Permission.ACCESS_VIEW, Permission.VISITOR_APPROVE})
  @LogAction(module = "M09", value = "通过访客预约")
  @PostMapping("/{id}/approve")
  ApiResponse<BookingView> approve(@PathVariable long id, @RequestBody ApproveRequest q) {
    return ApiResponse.ok(service.approve(id, q.needParking()));
  }

  @RequirePermission({Permission.ACCESS_VIEW, Permission.VISITOR_APPROVE})
  @LogAction(module = "M09", value = "拒绝访客预约")
  @PostMapping("/{id}/reject")
  ApiResponse<BookingView> reject(@PathVariable long id, @Valid @RequestBody RejectRequest q) {
    return ApiResponse.ok(service.reject(id, q.reason()));
  }

  @RequirePermission({Permission.ACCESS_VIEW, Permission.VISITOR_APPROVE})
  @LogAction(module = "M09", value = "重发访客通行码")
  @PostMapping("/{id}/qr-code")
  ApiResponse<BookingView> qrCode(@PathVariable long id) {
    return ApiResponse.ok(service.reissue(id));
  }
}
