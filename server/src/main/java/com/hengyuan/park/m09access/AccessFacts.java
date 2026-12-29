package com.hengyuan.park.m09access;

import static com.hengyuan.park.m09access.AccessScope.startOf;
import static com.hengyuan.park.m09access.AccessScope.today;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.AssistantSource;
import com.hengyuan.park.m09access.AccessMapper.BookingFilter;
import com.hengyuan.park.m09access.AccessMapper.Hour;
import com.hengyuan.park.m09access.AccessMapper.People;
import com.hengyuan.park.m09access.AccessMapper.Spaces;
import com.hengyuan.park.m09access.AccessMapper.StatusCount;
import com.hengyuan.park.m09access.Codes.BookingStatus;
import com.hengyuan.park.m09access.Codes.SubjectType;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.ToIntFunction;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

/** 给 AI 助手和日报的通行数。只能看来访自己的人，只给访客这一组。 */
@Component
class AccessFacts implements AssistantSource {
  private static final String PATH = "#/access";
  private final AccessMapper mapper;

  AccessFacts(AccessMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public String need() {
    return Permission.ACCESS_VIEW;
  }

  @Override
  public List<Fact> facts(LocalDate date, CurrentUser user) {
    OffsetDateTime start = startOf(date);
    OffsetDateTime end = startOf(date.plusDays(1));
    Long only = AccessScope.hostOnly(user);
    List<Fact> out = new ArrayList<>();
    if (only == null) {
      flow(out, date, start, end, SubjectType.PERSON);
      flow(out, date, start, end, SubjectType.VEHICLE);
    }
    visitors(out, start, end, only);
    // 以前的某天一次过闸、一个访客都没有，不给一组 0
    boolean nothing = !date.equals(today()) && out.stream().flatMap(f -> f.data().values().stream()).allMatch(v -> v == null || v.equals(0));
    return nothing ? List.of() : out;
  }

  /** 在园人数、在场车辆、空车位只有现在的，查以前的日期时不给。那天系统还没报过数，就不给这一组。 */
  private void flow(List<Fact> out, LocalDate date, OffsetDateTime start, OffsetDateTime end, SubjectType type) {
    OffsetDateTime first = mapper.firstAt(type);
    if (first == null || !first.isBefore(end)) return;
    boolean person = type == SubjectType.PERSON;
    boolean now = date.equals(today());
    List<Hour> hours = mapper.hourly(start, end, type);
    Map<String, Object> d = new LinkedHashMap<>();
    d.put(person ? "入园人次" : "入场车次", sum(hours, Hour::inCount));
    d.put(person ? "离园人次" : "离场车次", sum(hours, Hour::outCount));
    if (now && person) {
      People p = mapper.peopleInPark(start);
      d.put("在园人数", p.employee() + p.visitor());
      d.put("在园员工", p.employee());
      d.put("在园访客", p.visitor());
    } else if (now) {
      Spaces s = mapper.spaceCounts();
      boolean known = s.total() > 0;
      d.put("在场车辆", mapper.carsInPark());
      d.put("空车位", known ? s.free() : null);
      d.put("车位总数", known ? s.total() : null);
      d.put("空闲充电车位", known ? s.chargerFree() : null);
    }
    out.add(new Fact(person ? "人员通行" : "车辆和车位", now ? mapper.lastAt(type) : end, PATH, d));
  }

  private static int sum(List<Hour> hours, ToIntFunction<Hour> value) {
    return hours.stream().mapToInt(value).sum();
  }

  private void visitors(List<Fact> out, OffsetDateTime start, OffsetDateTime end, Long only) {
    Map<BookingStatus, Integer> n = mapper.bookingCounts(new BookingFilter(null, null, null, start, end, only)).stream()
        .collect(Collectors.toMap(StatusCount::status, StatusCount::total));
    if (n.isEmpty()) return;
    Map<String, Object> d = new LinkedHashMap<>();
    d.put("预约人数", n.values().stream().mapToInt(Integer::intValue).sum());
    for (BookingStatus s : BookingStatus.values()) d.put(s.text() + "人数", n.getOrDefault(s, 0));
    out.add(new Fact("访客预约", null, PATH, d));
  }
}
