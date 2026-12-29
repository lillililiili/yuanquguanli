package com.hengyuan.park.m09access;

import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.PassageReceived;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m09access.AccessMapper.BookingRow;
import com.hengyuan.park.m09access.AccessMapper.Gate;
import com.hengyuan.park.m09access.AccessMapper.NewRecord;
import com.hengyuan.park.m09access.AccessMapper.Person;
import com.hengyuan.park.m09access.AccessMapper.RecordView;
import com.hengyuan.park.m09access.AccessMapper.Session;
import com.hengyuan.park.m09access.AccessMapper.Space;
import com.hengyuan.park.m09access.Codes.Direction;
import com.hengyuan.park.m09access.Codes.Method;
import com.hengyuan.park.m09access.Codes.Result;
import com.hengyuan.park.m09access.Codes.SpaceStatus;
import com.hengyuan.park.m09access.Codes.SubjectType;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 一次过闸怎么记：存记录、加小时统计、改访客预约和停车状态。系统报来的和人工补登记的走同一条路。 */
@Service
class PassageService {
  private static final Logger log = LoggerFactory.getLogger(PassageService.class);
  /** 晚到超过这么久的算补传，只存历史，不报警。 */
  private static final Duration LATE = Duration.ofMinutes(10);
  private final AccessMapper mapper;
  private final AlarmReporter alarms;
  private final PushHub push;

  PassageService(AccessMapper mapper, AlarmReporter alarms, PushHub push) {
    this.mapper = mapper;
    this.alarms = alarms;
    this.push = push;
  }

  /** 门禁、停车系统报来的。看不懂的记日志跳过，不影响后面的。 */
  @EventListener
  @Transactional
  public void on(PassageReceived e) {
    NewRecord r = new NewRecord();
    try {
      r.direction = Direction.valueOf(e.direction());
      r.subjectType = SubjectType.valueOf(e.subjectType());
      r.method = Method.valueOf(e.method());
      r.result = Result.valueOf(e.result());
    } catch (IllegalArgumentException | NullPointerException x) {
      log.warn("通行记录看不懂，没有存：{} {} {}", e.source(), e.recordNo(), x.getMessage());
      return;
    }
    Gate gate = mapper.gates().stream().filter(g -> g.code().equals(e.gateCode())).findFirst().orElse(null);
    if (gate == null || e.passedAt() == null || r.method == Method.MANUAL) {
      log.warn("通行记录的出入口没登记，或缺时间，没有存：{} {} 出入口 {}", e.source(), e.recordNo(), e.gateCode());
      return;
    }
    r.source = e.source();
    r.sourceRecordNo = e.recordNo();
    r.gateId = gate.id();
    r.gateName = gate.name();
    r.denyReason = e.denyReason();
    r.passedAt = e.passedAt();
    r.plateNo = Plates.clean(e.plateNo());
    fillSubject(r, e);
    store(r, e.spaceNo());
  }

  private void fillSubject(NewRecord r, PassageReceived e) {
    Person p = null;
    if (r.subjectType == SubjectType.VEHICLE) {
      if (r.plateNo != null) {
        lockCar(r.plateNo);
        Session s = r.direction == Direction.OUT ? mapper.openSession(r.plateNo) : null;
        LocalDate day = AccessScope.dateOf(r.passedAt);
        r.bookingId = s != null ? s.bookingId()
            : mapper.bookingByPlate(r.plateNo, AccessScope.startOf(day), AccessScope.startOf(day.plusDays(1)), r.passedAt);
        if (r.bookingId == null) p = mapper.ownerOf(r.plateNo);
      }
    } else if (e.visitToken() != null) {
      r.bookingId = mapper.bookingByToken(Tokens.sha256(e.visitToken()));
    } else if (e.personNo() != null) {
      p = mapper.personByNo(e.personNo());
    }
    if (p != null) {
      r.personId = p.id();
      r.name = p.name();
      r.department = p.department();
    }
  }

  void lockCar(String plateNo) {
    mapper.lock("car:" + plateNo);
  }

  /** 存一条并改相关状态。同一条报两次，第二次什么都不做，返回 null。 */
  RecordView store(NewRecord r, String spaceNo) {
    BookingRow booking = null;
    if (r.bookingId != null) {
      booking = mapper.lockBooking(r.bookingId);
      r.name = booking.visitorName();
      r.department = booking.company();
    }
    boolean car = r.subjectType == SubjectType.VEHICLE && r.plateNo != null && r.result != Result.DENIED
        && !mapper.hasLaterCarRecord(r.plateNo, r.passedAt);
    Session session = car ? mapper.openSession(r.plateNo) : null;
    Space space = null;
    if (car && r.direction == Direction.IN) {
      space = spaceNo != null ? mapper.spaceByNo(spaceNo)
          : booking != null && booking.parkingStatus() == Codes.ParkingStatus.ASSIGNED ? mapper.space(booking.spaceId()) : null;
      if (space != null) r.spaceNo = space.spaceNo();
    } else if (session != null) {
      r.spaceNo = session.spaceNo();
    }
    if (mapper.insertRecord(r) == 0) return null;

    boolean denied = r.result == Result.DENIED;
    mapper.addHourly(r.gateId, r.passedAt, r.subjectType, !denied && r.direction == Direction.IN ? 1 : 0,
        !denied && r.direction == Direction.OUT ? 1 : 0, denied ? 1 : 0);
    if (car && r.direction == Direction.IN) carIn(r, session, space, booking);
    if (car && r.direction == Direction.OUT && session != null) carOut(r, session);
    if (!denied && booking != null && r.subjectType == SubjectType.PERSON) visitorPassed(r, booking);
    if (r.result == Result.ALARM && r.passedAt.isAfter(OffsetDateTime.now().minus(LATE))) alarm(r);

    RecordView view = mapper.record(r.id);
    Long host = booking == null ? null : booking.hostUserId();
    push.publish("parking", "passage", String.valueOf(r.id), view, u -> AccessScope.canSee(u, host));
    return view;
  }

  private void carIn(NewRecord r, Session old, Space space, BookingRow booking) {
    if (old != null) { // 上次出场没识别到，用这次进场的时间结束，出口留空
      mapper.closeParking(old.id(), r.passedAt, null);
      if (old.spaceId() != null) mapper.freeSpace(old.spaceId());
    }
    mapper.openParking(r.plateNo, space, r.bookingId, r.passedAt, r.gateName);
    if (space == null) return;
    mapper.setSpace(space.id(), SpaceStatus.OCCUPIED);
    if (booking != null && !space.id().equals(booking.spaceId())) { // 没停在预留的车位
      if (booking.parkingStatus() == Codes.ParkingStatus.ASSIGNED) mapper.freeSpace(booking.spaceId());
      mapper.assignSpace(booking.id(), space.id());
    }
  }

  private void carOut(NewRecord r, Session s) {
    mapper.closeParking(s.id(), r.passedAt, r.gateName);
    if (s.spaceId() != null) mapper.freeSpace(s.spaceId());
    if (s.bookingId() != null) mapper.releaseSpace(s.bookingId());
  }

  private void visitorPassed(NewRecord r, BookingRow b) {
    OffsetDateTime leftAt = r.direction == Direction.OUT ? r.passedAt : null;
    if (r.direction == Direction.IN && mapper.arrive(b.id(), r.passedAt) > 0) leftAt = mapper.firstOutAfter(b.id(), r.passedAt);
    if (leftAt == null || mapper.leave(b.id(), leftAt) == 0) return;
    mapper.revokePermit(b.id(), "已离园");
    // 车还在场就等车走了再放车位
    if (!mapper.visitorCarInPark(b.id())) releaseSpace(b.id(), b.spaceId());
  }

  void releaseSpace(long bookingId, Long spaceId) {
    if (mapper.releaseSpace(bookingId) > 0 && spaceId != null) mapper.freeSpace(spaceId);
  }

  private void alarm(NewRecord r) {
    String who = r.plateNo != null ? r.plateNo : r.name != null ? r.name : "未识别人员";
    alarms.report(new AlarmReporter.Signal("ACCESS", r.source + ":" + r.sourceRecordNo, "ACCESS", "NORMAL",
        r.gateName + "通行告警", who + r.direction.text() + (r.denyReason == null ? "" : "，" + r.denyReason), null, null, null,
        null, r.passedAt));
  }
}
