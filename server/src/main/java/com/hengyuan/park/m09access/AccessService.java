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
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m09access.AccessController.Hourly;
import com.hengyuan.park.m09access.AccessController.ManualRequest;
import com.hengyuan.park.m09access.AccessController.SearchResult;
import com.hengyuan.park.m09access.AccessController.Summary;
import com.hengyuan.park.m09access.AccessMapper.BookingFilter;
import com.hengyuan.park.m09access.AccessMapper.BookingRow;
import com.hengyuan.park.m09access.AccessMapper.Flow;
import com.hengyuan.park.m09access.AccessMapper.Forecast;
import com.hengyuan.park.m09access.AccessMapper.Gate;
import com.hengyuan.park.m09access.AccessMapper.Hour;
import com.hengyuan.park.m09access.AccessMapper.NewRecord;
import com.hengyuan.park.m09access.AccessMapper.People;
import com.hengyuan.park.m09access.AccessMapper.RecordFilter;
import com.hengyuan.park.m09access.AccessMapper.RecordView;
import com.hengyuan.park.m09access.AccessMapper.Session;
import com.hengyuan.park.m09access.AccessMapper.SpaceView;
import com.hengyuan.park.m09access.AccessMapper.Spaces;
import com.hengyuan.park.m09access.Codes.BookingStatus;
import com.hengyuan.park.m09access.Codes.Direction;
import com.hengyuan.park.m09access.Codes.Method;
import com.hengyuan.park.m09access.Codes.Result;
import com.hengyuan.park.m09access.Codes.SpaceStatus;
import com.hengyuan.park.m09access.Codes.SubjectType;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 通行统计、记录、检索、车位、人工补登记。 */
@Service
class AccessService {
  private static final Map<String, String> SORTABLE = Map.of("passedAt", "passed_at");
  private final AccessMapper mapper;
  private final PassageService passages;

  AccessService(AccessMapper mapper, PassageService passages) {
    this.mapper = mapper;
    this.passages = passages;
  }

  /** 门禁或停车系统一条都没报过，对应的数返回空，不当成 0。 */
  Summary summary() {
    Long only = AccessScope.hostOnly();
    OffsetDateTime start = startOf(today());
    OffsetDateTime end = startOf(today().plusDays(1));
    Map<BookingStatus, Integer> today = mapper.bookingCounts(new BookingFilter(null, null, null, start, end, only)).stream()
        .collect(Collectors.toMap(AccessMapper.StatusCount::status, AccessMapper.StatusCount::total));
    int visitors = today.getOrDefault(BookingStatus.ARRIVED, 0) + today.getOrDefault(BookingStatus.LEFT, 0);
    int pending = mapper.bookingCounts(new BookingFilter(null, null, BookingStatus.PENDING, null, null, only)).stream()
        .mapToInt(AccessMapper.StatusCount::total).sum();
    OffsetDateTime personAt = only == null ? mapper.lastAt(SubjectType.PERSON) : null;
    OffsetDateTime carAt = only == null ? mapper.lastAt(SubjectType.VEHICLE) : null;
    People p = personAt == null ? null : mapper.peopleInPark(start);
    Flow people = personAt == null ? null : mapper.flow(start, SubjectType.PERSON);
    Flow cars = carAt == null ? null : mapper.flow(start, SubjectType.VEHICLE);
    Spaces s = carAt == null ? null : mapper.spaceCounts();
    if (s != null && s.total() == 0) s = null;
    OffsetDateTime dataAt = personAt == null || (carAt != null && carAt.isAfter(personAt)) ? carAt : personAt;
    return new Summary(p == null ? null : p.employee() + p.visitor(), p == null ? null : p.employee(),
        p == null ? null : p.visitor(), people == null ? null : people.inCount(), people == null ? null : people.outCount(),
        visitors, pending, carAt == null ? null : mapper.carsInPark(), cars == null ? null : cars.inCount(),
        cars == null ? null : cars.outCount(), carAt == null ? null : mapper.carsWithoutSpace(), s == null ? null : s.total(),
        s == null ? null : s.free(), s == null ? null : s.chargerTotal(), s == null ? null : s.chargerFree(), dataAt);
  }

  /** 只返回系统报过数的小时。中间没人过的小时是 0，还没到的小时不返回。 */
  Hourly hourly(LocalDate date, SubjectType type) {
    AccessScope.requireWholePark();
    LocalDate day = date == null ? today() : date;
    OffsetDateTime start = startOf(day);
    OffsetDateTime end = startOf(day.plusDays(1));
    OffsetDateTime first = mapper.firstAt(type);
    OffsetDateTime last = mapper.lastAt(type);
    List<Hour> items = new ArrayList<>();
    if (first != null) {
      Map<Instant, Hour> rows = mapper.hourly(start, end, type).stream()
          .collect(Collectors.toMap(h -> h.hourStart().toInstant(), Function.identity()));
      for (OffsetDateTime h = start; h.isBefore(end) && !h.isAfter(last); h = h.plusHours(1)) {
        if (h.plusHours(1).isAfter(first)) items.add(rows.getOrDefault(h.toInstant(), new Hour(h, 0, 0, 0)));
      }
    }
    List<Forecast> forecast = mapper.forecast(start, end, type);
    return new Hourly(items, forecast.isEmpty() ? null : forecast);
  }

  RecordFilter filter(String keyword, Long gateId, Direction direction, SubjectType subjectType, List<Result> result,
      Boolean visitorOnly, Long personId, Long bookingId, String plateNo, OffsetDateTime startAt, OffsetDateTime endAt) {
    String k = keyword == null || keyword.isBlank() ? null : keyword.strip();
    return new RecordFilter(k, Plates.clean(k), gateId, direction, subjectType, result, visitorOnly, personId, bookingId,
        Plates.clean(plateNo), startAt, endAt, AccessScope.hostOnly());
  }

  PageResult<RecordView> records(RecordFilter f, PageQuery q) {
    return PageResult.of(mapper.records(q.toPage(SORTABLE, "-passedAt"), f), r -> r);
  }

  List<Gate> gates() {
    return mapper.gates();
  }

  /** 停车系统没接通时不知道车位占没占，返回空列表。 */
  List<SpaceView> spaces(String zone, SpaceStatus status) {
    AccessScope.requireWholePark();
    return mapper.lastAt(SubjectType.VEHICLE) == null ? List.of() : mapper.spaces(zone, status);
  }

  SearchResult search(String keyword) {
    String q = keyword.strip();
    if (q.isEmpty()) throw BizException.field("keyword", "请输入姓名或车牌");
    OffsetDateTime start = startOf(today());
    OffsetDateTime end = startOf(today().plusDays(1));
    Long only = AccessScope.hostOnly();
    return new SearchResult(mapper.findPeople(q, start, end, only), mapper.findVehicles(q, Plates.clean(q), start, end, only));
  }

  static boolean canRegister(CurrentUser u) {
    return AccessScope.hostOnly(u) == null && !"VISITOR_APPROVER".equals(u.roleCode());
  }

  /** 人工补登记：设备漏记时，把实际发生过的通行补上。 */
  @Transactional
  RecordView manual(ManualRequest q, String idempotencyKey) {
    CurrentUser me = Auth.user();
    if (!canRegister(me)) throw new BizException(ErrorCode.FORBIDDEN);
    if (q.passedAt().isAfter(OffsetDateTime.now().plusMinutes(1))) throw BizException.field("passedAt", "时间不能晚于现在");
    Gate gate = mapper.gates().stream().filter(g -> g.id().equals(q.gateId())).findFirst()
        .orElseThrow(() -> BizException.field("gateId", "请重新选择出入口"));
    if (gate.type() != q.subjectType()) throw BizException.field("gateId", "这个出入口不走" + q.subjectType().text());

    NewRecord r = new NewRecord();
    r.source = "MANUAL";
    r.sourceRecordNo = Tokens.sha256(me.id() + ":" + idempotencyKey);
    r.gateId = gate.id();
    r.gateName = gate.name();
    r.direction = q.direction();
    r.subjectType = q.subjectType();
    r.method = Method.MANUAL;
    r.result = Result.PASSED;
    r.passedAt = q.passedAt();
    r.bookingId = q.bookingId();
    r.manualBy = me.id();
    r.manualByName = me.realName();
    r.manualReason = q.reason().strip();
    if (q.subjectType() == SubjectType.VEHICLE) checkCar(r, Plates.require(q.plateNo()));
    else checkVisitor(r);
    RecordView v = passages.store(r, null);
    if (v == null) throw new BizException(ErrorCode.WRONG_STATUS, "这条已经补登记过了");
    LogTarget.set("通行记录", v.id().toString(), Objects.requireNonNullElse(v.name(), v.plateNo()) + " " + r.direction.text());
    return v;
  }

  private void checkVisitor(NewRecord r) {
    if (r.bookingId == null) throw BizException.field("bookingId", "请选择访客预约");
    BookingRow b = BookingService.require(mapper.lockBooking(r.bookingId));
    if (r.direction == Direction.IN) {
      if (b.status() != BookingStatus.APPROVED) throw new BizException(ErrorCode.WRONG_STATUS, "这条预约" + b.status().text() + "，不能补入园");
      if (!dateOf(r.passedAt).equals(dateOf(b.visitStart()))) throw BizException.field("passedAt", "要在预约当天");
    } else {
      if (b.status() != BookingStatus.ARRIVED) throw new BizException(ErrorCode.WRONG_STATUS, "这条预约" + b.status().text() + "，不能补离园");
      if (!r.passedAt.isAfter(b.arrivedAt())) throw BizException.field("passedAt", "要晚于入园时间");
    }
  }

  private void checkCar(NewRecord r, String plateNo) {
    BookingRow b = r.bookingId == null ? null : BookingService.require(mapper.booking(r.bookingId));
    r.plateNo = plateNo != null ? plateNo : b == null ? null : b.plateNo();
    if (r.plateNo == null) throw BizException.field("plateNo", "请输入车牌号");
    if (b != null && !r.plateNo.equals(b.plateNo())) throw BizException.field("plateNo", "和预约的车牌不一样");
    passages.lockCar(r.plateNo);
    Session s = mapper.openSession(r.plateNo);
    if (r.direction == Direction.IN) {
      if (s != null) throw new BizException(ErrorCode.WRONG_STATUS, "这辆车已经在场");
      if (b != null && b.status() != BookingStatus.APPROVED && b.status() != BookingStatus.ARRIVED) {
        throw new BizException(ErrorCode.WRONG_STATUS, "这条预约" + b.status().text() + "，不能补入场");
      }
    } else {
      if (s == null) throw new BizException(ErrorCode.WRONG_STATUS, "这辆车不在场");
      if (!r.passedAt.isAfter(s.enteredAt())) throw BizException.field("passedAt", "要晚于入场时间");
      r.bookingId = s.bookingId();
    }
    if (mapper.hasLaterCarRecord(r.plateNo, r.passedAt)) throw BizException.field("passedAt", "这辆车在这之后已有通行记录");
  }
}
