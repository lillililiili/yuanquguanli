package com.hengyuan.park.m09access;

import static com.hengyuan.park.m09access.AccessScope.dateOf;
import static com.hengyuan.park.m09access.AccessScope.startOf;
import static com.hengyuan.park.m09access.AccessScope.today;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m09access.AccessMapper.BookingFilter;
import com.hengyuan.park.m09access.AccessMapper.BookingRow;
import com.hengyuan.park.m09access.AccessMapper.NewBooking;
import com.hengyuan.park.m09access.AccessMapper.Space;
import com.hengyuan.park.m09access.BookingController.BookingView;
import com.hengyuan.park.m09access.BookingController.CreateRequest;
import com.hengyuan.park.m09access.Codes.BookingStatus;
import com.hengyuan.park.m09access.Codes.ParkingStatus;
import com.hengyuan.park.m09access.Codes.PermitStatus;
import com.hengyuan.park.m09access.Codes.VehicleStatus;
import com.hengyuan.park.m09access.Codes.SpaceStatus;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 访客预约：新建、审批、发临时权限、过期处理。状态怎么变见 CONTEXT.md 第 3.3 节。 */
@Service
class BookingService {
  private static final Map<String, String> SORTABLE = Map.of("visitStart", "visit_start", "bookingNo", "booking_no", "todo", "todo");
  private final AccessMapper mapper;
  private final PassageService passages;
  private final UserDirectory users;
  private final PushHub push;

  BookingService(AccessMapper mapper, PassageService passages, UserDirectory users, PushHub push) {
    this.mapper = mapper;
    this.passages = passages;
    this.users = users;
    this.push = push;
  }

  static BookingFilter filter(String keyword, BookingStatus status, OffsetDateTime startAt, OffsetDateTime endAt) {
    String k = keyword == null || keyword.isBlank() ? null : keyword.strip();
    return new BookingFilter(k, Plates.clean(k), status, startAt, endAt, AccessScope.hostOnly());
  }

  PageResult<BookingView> list(BookingFilter f, PageQuery q) {
    CurrentUser u = Auth.user();
    return PageResult.of(mapper.bookings(q.toPage(SORTABLE, "-visitStart"), f), b -> view(b, u, null));
  }

  Map<String, Object> counts(BookingFilter f) {
    Map<BookingStatus, Integer> by = new LinkedHashMap<>();
    for (BookingStatus s : BookingStatus.values()) by.put(s, 0);
    mapper.bookingCounts(f).forEach(c -> by.put(c.status(), c.total()));
    return Map.of("byStatus", by, "total", by.values().stream().mapToInt(i -> i).sum());
  }

  BookingView get(long id) {
    return view(require(mapper.booking(id)), Auth.user(), null);
  }

  /** 能选谁当受访人：有审批权限的人。只能看自己的人，只能给自己约。 */
  List<UserBrief> hosts() {
    Long only = AccessScope.hostOnly();
    return users.withPermission(Permission.VISITOR_APPROVE).stream().filter(u -> only == null || only.equals(u.id())).toList();
  }

  @Transactional
  BookingView create(CreateRequest q, String idempotencyKey) {
    CurrentUser me = Auth.user();
    String key = Tokens.sha256(me.id() + ":" + idempotencyKey);
    Long done = mapper.bookingByKey(key);
    if (done != null) return get(done);
    if (!q.visitEnd().isAfter(q.visitStart())) throw BizException.field("visitEnd", "离开时间要晚于到访时间");
    if (!q.visitEnd().isAfter(OffsetDateTime.now())) throw BizException.field("visitEnd", "预约时间已经过了");
    if (!dateOf(q.visitStart()).equals(dateOf(q.visitEnd()))) throw BizException.field("visitEnd", "到访和离开要在同一天");
    UserBrief host = hosts().stream().filter(u -> u.id().equals(q.hostUserId())).findFirst()
        .orElseThrow(() -> BizException.field("hostUserId", "请重新选择受访人"));

    NewBooking b = new NewBooking();
    b.visitorName = q.visitorName().strip();
    b.visitorPhone = q.visitorPhone();
    b.company = q.company() == null || q.company().isBlank() ? null : q.company().strip();
    b.hostUserId = host.id();
    b.hostName = host.realName();
    b.hostDept = host.departmentName();
    b.reason = q.reason().strip();
    b.plateNo = Plates.require(q.plateNo());
    b.visitStart = q.visitStart();
    b.visitEnd = q.visitEnd();
    b.idempotencyKey = key;
    String prefix = "VB-" + today().format(DateTimeFormatter.BASIC_ISO_DATE) + "-";
    mapper.lock(prefix);
    b.bookingNo = prefix + String.format("%03d", mapper.lastBookingSeq(prefix) + 1);
    try {
      mapper.insertBooking(b);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "visitorPhone", "这个手机号在同一时间已有预约");
    }
    LogTarget.set("访客预约", b.bookingNo, null);
    return changed(b.id, null);
  }

  @Transactional
  BookingView approve(long id, boolean needParking) {
    BookingRow b = lockPending(id);
    if (!b.visitEnd().isAfter(OffsetDateTime.now())) throw new BizException(ErrorCode.WRONG_STATUS, "预约时间已过，只能拒绝");
    if (needParking) {
      if (b.plateNo() == null) throw BizException.field("needParking", "没填车牌，不能留车位");
      Space s = mapper.freeSpaceForVisitor();
      if (s == null) throw BizException.field("needParking", "没有空车位了");
      mapper.setSpace(s.id(), SpaceStatus.RESERVED);
      mapper.assignSpace(id, s.id());
    }
    mapper.approve(id, Auth.user().id());
    return changed(id, QrCode.dataUrl(issue(id)));
  }

  @Transactional
  BookingView reject(long id, String reason) {
    lockPending(id);
    mapper.reject(id, Auth.user().id(), reason.strip());
    return changed(id, null);
  }

  /** 通行码只在生成时给一次，库里不存原文。再要就重发，旧码作废。 */
  @Transactional
  BookingView reissue(long id) {
    BookingRow b = require(mapper.lockBooking(id));
    LogTarget.set("访客预约", b.bookingNo(), null);
    if (!canReissue(b)) throw new BizException(ErrorCode.WRONG_STATUS, "临时权限没有生效，不能出通行码");
    return changed(id, QrCode.dataUrl(issue(id)));
  }

  String issue(long id) {
    String token = Tokens.random(24);
    mapper.issuePermit(id, Tokens.sha256(token));
    return token;
  }

  private BookingRow lockPending(long id) {
    BookingRow b = require(mapper.lockBooking(id));
    LogTarget.set("访客预约", b.bookingNo(), null);
    if (b.status() != BookingStatus.PENDING) throw new BizException(ErrorCode.WRONG_STATUS, "这条预约" + b.status().text() + "，请刷新");
    return b;
  }

  /** 看不到的也按“没找到”报。 */
  static BookingRow require(BookingRow b) {
    if (b == null || !AccessScope.canSee(Auth.user(), b.hostUserId())) throw BizException.notFound();
    return b;
  }

  private BookingView changed(long id, String qrCodeUrl) {
    BookingRow b = mapper.booking(id);
    push.publish("parking", "booking", String.valueOf(id), null, u -> AccessScope.canSee(u, b.hostUserId()));
    return view(b, Auth.user(), qrCodeUrl);
  }

  private static boolean canReissue(BookingRow b) {
    return b.status() == BookingStatus.APPROVED && b.permitStatus() == PermitStatus.ACTIVE;
  }

  private static BookingView view(BookingRow b, CurrentUser u, String qrCodeUrl) {
    List<String> actions = new ArrayList<>();
    boolean approver = u.can(Permission.VISITOR_APPROVE) && AccessScope.canSee(u, b.hostUserId());
    if (approver && b.status() == BookingStatus.PENDING) {
      if (b.visitEnd().isAfter(OffsetDateTime.now())) actions.add("APPROVE");
      actions.add("REJECT");
    }
    if (approver && canReissue(b)) actions.add("QR_CODE");
    if (AccessService.canRegister(u)) {
      if (b.status() == BookingStatus.APPROVED && dateOf(b.visitStart()).equals(today())) actions.add("PERSON_IN");
      if (b.status() == BookingStatus.ARRIVED) actions.add("PERSON_OUT");
      boolean here = b.status() == BookingStatus.ARRIVED || actions.contains("PERSON_IN");
      if (b.vehicleInPark()) actions.add("VEHICLE_OUT");
      else if (b.plateNo() != null && here) actions.add("VEHICLE_IN");
    }
    String phone = b.visitorPhone();
    return new BookingView(b.id(), b.bookingNo(), b.visitorName(), phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4),
        b.company(), b.hostUserId(), b.hostName(), b.reason(), b.plateNo(), b.visitStart(), b.visitEnd(), b.status(),
        b.rejectReason(), b.permitStatus(), b.parkingStatus(), b.parkingStatus() == ParkingStatus.NONE ? null : b.spaceNo(),
        b.arrivedAt(), b.leftAt(), b.vehicleInPark(), vehicle(b), actions, qrCodeUrl);
  }

  private static VehicleStatus vehicle(BookingRow b) {
    if (b.vehicleInPark()) return VehicleStatus.IN_PARK;
    if (b.vehicleCame()) return VehicleStatus.OUT;
    return b.plateNo() == null ? null : VehicleStatus.NOT_IN;
  }

  /** 每 5 分钟：昨天及以前没来的标未到访，到期的临时权限收回。 */
  @Transactional
  @Scheduled(cron = "20 */5 * * * *")
  public void expire() {
    for (Long id : mapper.notArrived(startOf(today()))) {
      BookingRow b = mapper.booking(id);
      if (mapper.noShow(id) == 0) continue;
      mapper.revokePermit(id, "未到访");
      if (!mapper.visitorCarInPark(id)) passages.releaseSpace(id, b.spaceId());
    }
    mapper.revokeExpired();
  }
}
