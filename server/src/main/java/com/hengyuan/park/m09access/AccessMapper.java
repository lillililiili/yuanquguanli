package com.hengyuan.park.m09access;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.m09access.Codes.BookingStatus;
import com.hengyuan.park.m09access.Codes.Direction;
import com.hengyuan.park.m09access.Codes.Method;
import com.hengyuan.park.m09access.Codes.ParkingStatus;
import com.hengyuan.park.m09access.Codes.PermitStatus;
import com.hengyuan.park.m09access.Codes.PersonKind;
import com.hengyuan.park.m09access.Codes.Result;
import com.hengyuan.park.m09access.Codes.SpaceStatus;
import com.hengyuan.park.m09access.Codes.SubjectType;
import com.hengyuan.park.m09access.Codes.UsageType;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M09 的查询和写入。record 的字段顺序要和 SELECT 的列一致。 */
@Mapper
interface AccessMapper {

  // ———— 出入口、人、车 ————

  record Gate(Long id, String code, String name, SubjectType type) {}

  record Person(Long id, String name, String department) {}

  @Select("SELECT id, code, name, type FROM gates WHERE deleted_at IS NULL ORDER BY id")
  List<Gate> gates();

  @Select("SELECT id, name, department FROM people WHERE person_no = #{no} AND deleted_at IS NULL")
  Person personByNo(@Param("no") String personNo);

  @Select("""
      SELECT p.id, p.name, p.department FROM vehicles v JOIN people p ON p.id = v.person_id
      WHERE v.plate_no = #{plate} AND v.deleted_at IS NULL""")
  Person ownerOf(@Param("plate") String plateNo);

  // ———— 通行记录 ————

  /** 查询条件。hostOnly 是数据范围，不是用户填的。 */
  record RecordFilter(String keyword, String plate, Long gateId, Direction direction, SubjectType subjectType,
      List<Result> result, Boolean visitorOnly, Long personId, Long bookingId, String plateNo, OffsetDateTime startAt,
      OffsetDateTime endAt, Long hostOnly) {}

  record RecordView(Long id, OffsetDateTime passedAt, String gateName, Direction direction, SubjectType subjectType,
      String name, String departmentName, String plateNo, Method method, String spaceNo, Result result, String denyReason,
      Long personId, Long bookingId, String manualByName, String manualReason) {}

  String RECORD = """
      SELECT r.id, r.passed_at, r.gate_name_snapshot, r.direction, r.subject_type, r.name_snapshot, r.department_snapshot,
        r.plate_no, r.method, r.space_no_snapshot, r.result, r.deny_reason, r.person_id, r.booking_id,
        r.manual_by_name_snapshot, r.manual_reason
      FROM access_records r
      """;

  @Select("<script>" + RECORD + """
      <where>
        <if test="f.keyword != null">AND (position(lower(#{f.keyword}) in lower(coalesce(r.name_snapshot, ''))) > 0
          OR position(lower(#{f.keyword}) in lower(coalesce(r.department_snapshot, ''))) > 0
          <if test="f.plate != null">OR position(#{f.plate} in r.plate_no) > 0</if>)</if>
        <if test="f.gateId != null">AND r.gate_id = #{f.gateId}</if>
        <if test="f.direction != null">AND r.direction = #{f.direction}</if>
        <if test="f.subjectType != null">AND r.subject_type = #{f.subjectType}</if>
        <if test="f.result != null and f.result.size() > 0">AND r.result IN
          <foreach collection="f.result" item="x" open="(" separator="," close=")">#{x}</foreach></if>
        <if test="f.visitorOnly != null and f.visitorOnly">AND r.booking_id IS NOT NULL</if>
        <if test="f.personId != null">AND r.person_id = #{f.personId}</if>
        <if test="f.bookingId != null">AND r.booking_id = #{f.bookingId}</if>
        <if test="f.plateNo != null">AND r.plate_no = #{f.plateNo}</if>
        <if test="f.startAt != null">AND r.passed_at &gt;= #{f.startAt}</if>
        <if test="f.endAt != null">AND r.passed_at &lt; #{f.endAt}</if>
        <if test="f.hostOnly != null">AND r.booking_id IN (SELECT id FROM visitor_bookings WHERE host_user_id = #{f.hostOnly})</if>
      </where></script>""")
  Page<RecordView> records(Page<RecordView> page, @Param("f") RecordFilter f);

  @Select(RECORD + "WHERE r.id = #{id}")
  RecordView record(@Param("id") long id);

  /** 要写进去的一条。 */
  class NewRecord {
    public Long id;
    public String source;
    public String sourceRecordNo;
    public long gateId;
    public String gateName;
    public Direction direction;
    public SubjectType subjectType;
    public Long personId;
    public Long bookingId;
    public String name;
    public String department;
    public String plateNo;
    public String spaceNo;
    public Method method;
    public Result result;
    public String denyReason;
    public OffsetDateTime passedAt;
    public Long manualBy;
    public String manualByName;
    public String manualReason;
  }

  /** 同一条报两次，第二次返回 0。 */
  @Options(useGeneratedKeys = true, keyProperty = "id", keyColumn = "id")
  @Insert("""
      INSERT INTO access_records (source, source_record_no, gate_id, gate_name_snapshot, direction, subject_type, person_id,
        booking_id, name_snapshot, department_snapshot, plate_no, space_no_snapshot, method, result, deny_reason, passed_at,
        received_at, manual_by, manual_by_name_snapshot, manual_reason)
      VALUES (#{source}, #{sourceRecordNo}, #{gateId}, #{gateName}, #{direction}, #{subjectType}, #{personId},
        #{bookingId}, #{name}, #{department}, #{plateNo}, #{spaceNo}, #{method}, #{result}, #{denyReason}, #{passedAt},
        now(), #{manualBy}, #{manualByName}, #{manualReason})
      ON CONFLICT (source, source_record_no) DO NOTHING""")
  int insertRecord(NewRecord r);

  @Insert("""
      INSERT INTO access_hourly AS h (gate_id, hour_start, subject_type, in_count, out_count, denied_count)
      VALUES (#{gateId}, date_trunc('hour', #{passedAt}::timestamptz), #{subjectType}, #{in}, #{out}, #{denied})
      ON CONFLICT (gate_id, hour_start, subject_type) DO UPDATE SET in_count = h.in_count + excluded.in_count,
        out_count = h.out_count + excluded.out_count, denied_count = h.denied_count + excluded.denied_count,
        updated_at = now()""")
  void addHourly(@Param("gateId") long gateId, @Param("passedAt") OffsetDateTime passedAt,
      @Param("subjectType") SubjectType subjectType, @Param("in") int in, @Param("out") int out, @Param("denied") int denied);

  /** 同一个人、同一辆车的过闸排队处理，提交后放开。 */
  @Select("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('m09:' || #{key}, 0))) t")
  Integer lock(@Param("key") String key);

  // ———— 统计 ————

  record People(Long employee, Long visitor) {}

  record Flow(Integer inCount, Integer outCount) {}

  record Hour(OffsetDateTime hourStart, Integer inCount, Integer outCount, Integer deniedCount) {}

  record Forecast(OffsetDateTime time, Integer forecastCount) {}

  record Spaces(Integer total, Integer free, Integer chargerTotal, Integer chargerFree) {}

  /** 系统报来的最晚一条的时间，人工补登记的不算。一条都没有说明还没接通。 */
  @Select("""
      SELECT passed_at FROM access_records WHERE subject_type = #{type} AND source <> 'MANUAL'
      ORDER BY passed_at DESC LIMIT 1""")
  OffsetDateTime lastAt(@Param("type") SubjectType type);

  @Select("""
      SELECT passed_at FROM access_records WHERE subject_type = #{type} AND source <> 'MANUAL'
      ORDER BY passed_at LIMIT 1""")
  OffsetDateTime firstAt(@Param("type") SubjectType type);

  /** 今天最后一次过闸是入园的人。 */
  @Select("""
      SELECT count(*) FILTER (WHERE booking_id IS NULL) AS employee, count(*) FILTER (WHERE booking_id IS NOT NULL) AS visitor
      FROM (SELECT DISTINCT ON (person_id, booking_id) direction, booking_id FROM access_records
        WHERE passed_at >= #{start} AND subject_type = 'PERSON' AND result <> 'DENIED'
          AND (person_id IS NOT NULL OR booking_id IS NOT NULL)
        ORDER BY person_id, booking_id, passed_at DESC, id DESC) t
      WHERE direction = 'IN'""")
  People peopleInPark(@Param("start") OffsetDateTime start);

  @Select("""
      SELECT coalesce(sum(in_count), 0)::int AS in_count, coalesce(sum(out_count), 0)::int AS out_count
      FROM access_hourly WHERE hour_start >= #{start} AND subject_type = #{type}""")
  Flow flow(@Param("start") OffsetDateTime start, @Param("type") SubjectType type);

  @Select("""
      SELECT hour_start, sum(in_count)::int AS in_count, sum(out_count)::int AS out_count, sum(denied_count)::int AS denied_count
      FROM access_hourly WHERE hour_start >= #{start} AND hour_start < #{end} AND subject_type = #{type}
      GROUP BY hour_start ORDER BY hour_start""")
  List<Hour> hourly(@Param("start") OffsetDateTime start, @Param("end") OffsetDateTime end, @Param("type") SubjectType type);

  /** 最近一批预测。 */
  @Select("""
      SELECT target_time, forecast_count FROM leave_forecasts
      WHERE subject_type = #{type} AND target_time >= #{start} AND target_time < #{end} AND batch_no = (
        SELECT batch_no FROM leave_forecasts WHERE subject_type = #{type} AND target_time >= #{start} AND target_time < #{end}
        ORDER BY generated_at DESC, id DESC LIMIT 1)
      ORDER BY target_time""")
  List<Forecast> forecast(@Param("start") OffsetDateTime start, @Param("end") OffsetDateTime end, @Param("type") SubjectType type);

  // ———— 停车 ————

  record Session(Long id, Long spaceId, String spaceNo, Long bookingId, OffsetDateTime enteredAt) {}

  record Space(Long id, String spaceNo, String zone) {}

  record SpaceView(Long id, String spaceNo, String zone, Boolean hasCharger, UsageType usageType, SpaceStatus status,
      String plateNo, OffsetDateTime enteredAt, Boolean visitor) {}

  @Select("SELECT count(*)::int FROM parking_sessions WHERE left_at IS NULL")
  int carsInPark();

  @Select("SELECT count(*)::int FROM parking_sessions WHERE left_at IS NULL AND space_id IS NULL")
  int carsWithoutSpace();

  @Select("""
      SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'FREE')::int AS free,
        count(*) FILTER (WHERE has_charger)::int AS charger_total,
        count(*) FILTER (WHERE has_charger AND status = 'FREE')::int AS charger_free
      FROM parking_spaces WHERE deleted_at IS NULL""")
  Spaces spaceCounts();

  @Select("""
      <script>SELECT p.id, p.space_no, p.zone, p.has_charger, p.usage_type, p.status, coalesce(s.plate_no, b.plate_no) AS plate_no,
        s.entered_at, coalesce(s.booking_id, b.id) IS NOT NULL AS visitor
      FROM parking_spaces p
        LEFT JOIN LATERAL (SELECT plate_no, entered_at, booking_id FROM parking_sessions
          WHERE space_id = p.id AND left_at IS NULL ORDER BY entered_at DESC LIMIT 1) s ON true
        LEFT JOIN LATERAL (SELECT id, plate_no FROM visitor_bookings
          WHERE p.status = 'RESERVED' AND parking_space_id = p.id AND parking_status = 'ASSIGNED' LIMIT 1) b ON true
      WHERE p.deleted_at IS NULL
        <if test="zone != null">AND p.zone = #{zone}</if>
        <if test="status != null">AND p.status = #{status}</if>
      ORDER BY p.zone, p.space_no</script>""")
  List<SpaceView> spaces(@Param("zone") String zone, @Param("status") SpaceStatus status);

  @Select("SELECT id, space_no, zone FROM parking_spaces WHERE space_no = #{no} AND deleted_at IS NULL")
  Space spaceByNo(@Param("no") String spaceNo);

  @Select("SELECT id, space_no, zone FROM parking_spaces WHERE id = #{id}")
  Space space(@Param("id") long id);

  /** 给访客留一个空车位：先访客优先的，再普通的。充电车位和员工长期车位不给。 */
  @Select("""
      SELECT id, space_no, zone FROM parking_spaces
      WHERE status = 'FREE' AND usage_type IN ('VISITOR', 'GENERAL') AND NOT has_charger AND deleted_at IS NULL
      ORDER BY usage_type DESC, zone, space_no LIMIT 1 FOR UPDATE SKIP LOCKED""")
  Space freeSpaceForVisitor();

  @Update("UPDATE parking_spaces SET status = #{status}, updated_at = now() WHERE id = #{id}")
  void setSpace(@Param("id") long id, @Param("status") SpaceStatus status);

  /** 车走了或预约没来，放开车位。车位上还有别的车就不动。 */
  @Update("""
      UPDATE parking_spaces p SET status = 'FREE', updated_at = now() WHERE id = #{id}
        AND NOT EXISTS (SELECT 1 FROM parking_sessions s WHERE s.space_id = p.id AND s.left_at IS NULL)""")
  void freeSpace(@Param("id") long id);

  @Select("""
      SELECT id, space_id, space_no_snapshot, booking_id, entered_at FROM parking_sessions
      WHERE plate_no = #{plate} AND left_at IS NULL""")
  Session openSession(@Param("plate") String plateNo);

  @Select("SELECT count(*) > 0 FROM parking_sessions WHERE booking_id = #{bookingId} AND left_at IS NULL")
  boolean visitorCarInPark(@Param("bookingId") long bookingId);

  @Insert("""
      INSERT INTO parking_sessions (plate_no, space_id, space_no_snapshot, zone_snapshot, booking_id, entered_at,
        entry_gate_name_snapshot)
      VALUES (#{plate}, #{s.id}, #{s.spaceNo}, #{s.zone}, #{bookingId}, #{at}, #{gate})""")
  void openParking(@Param("plate") String plateNo, @Param("s") Space space, @Param("bookingId") Long bookingId,
      @Param("at") OffsetDateTime at, @Param("gate") String gateName);

  @Update("""
      UPDATE parking_sessions SET left_at = #{at}, exit_gate_name_snapshot = #{gate,jdbcType=VARCHAR}, updated_at = now()
      WHERE id = #{id}""")
  void closeParking(@Param("id") long id, @Param("at") OffsetDateTime at, @Param("gate") String gateName);

  /** 这辆车有没有比 at 更晚的过闸记录。有就说明手上这条是补传的旧记录。 */
  @Select("""
      SELECT count(*) > 0 FROM access_records
      WHERE plate_no = #{plate} AND subject_type = 'VEHICLE' AND result <> 'DENIED' AND passed_at > #{at}""")
  boolean hasLaterCarRecord(@Param("plate") String plateNo, @Param("at") OffsetDateTime at);

  // ———— 检索 ————

  record FoundPerson(PersonKind kind, Long personId, Long bookingId, String name, String departmentName, Boolean inPark,
      OffsetDateTime lastPassedAt, String lastGateName) {}

  record FoundVehicle(String plateNo, String ownerName, Boolean inPark, String spaceNo, OffsetDateTime enteredAt) {}

  /** 员工按姓名找；访客找今天有预约的和还在园的。 */
  @Select("""
      <script>SELECT t.kind, t.person_id, t.booking_id, t.name, t.department_name,
        coalesce(l.direction = 'IN' AND l.passed_at &gt;= #{start}, false) AS in_park, l.passed_at, l.gate_name_snapshot
      FROM (
        <if test="hostOnly == null">SELECT 'EMPLOYEE' AS kind, id AS person_id, NULL::bigint AS booking_id, name,
          department AS department_name FROM people WHERE deleted_at IS NULL AND position(lower(#{q}) in lower(name)) &gt; 0
        UNION ALL</if>
        SELECT 'VISITOR' AS kind, NULL::bigint AS person_id, id AS booking_id, visitor_name AS name, company AS department_name FROM visitor_bookings
        WHERE position(lower(#{q}) in lower(visitor_name)) &gt; 0
          AND ((visit_start &gt;= #{start} AND visit_start &lt; #{end}) OR status = 'ARRIVED')
          <if test="hostOnly != null">AND host_user_id = #{hostOnly}</if>
      ) t LEFT JOIN LATERAL (SELECT direction, passed_at, gate_name_snapshot FROM access_records r
        WHERE r.subject_type = 'PERSON' AND r.result &lt;&gt; 'DENIED' AND (r.person_id = t.person_id OR r.booking_id = t.booking_id)
        ORDER BY passed_at DESC, id DESC LIMIT 1) l ON true
      ORDER BY l.passed_at DESC NULLS LAST, t.name LIMIT 20</script>""")
  List<FoundPerson> findPeople(@Param("q") String keyword, @Param("start") OffsetDateTime start,
      @Param("end") OffsetDateTime end, @Param("hostOnly") Long hostOnly);

  /** 按车牌或车主找：登记过的、在场的、今天来访的。 */
  @Select("""
      <script>SELECT t.plate_no, max(t.owner) AS owner_name, bool_or(s.id IS NOT NULL) AS in_park, max(s.space_no_snapshot) AS space_no,
        max(s.entered_at) AS entered_at
      FROM (
        <if test="hostOnly == null">SELECT v.plate_no, p.name AS owner FROM vehicles v LEFT JOIN people p ON p.id = v.person_id
        WHERE v.deleted_at IS NULL
        UNION ALL SELECT plate_no, NULL FROM parking_sessions WHERE left_at IS NULL
        UNION ALL</if>
        SELECT plate_no, visitor_name AS owner FROM visitor_bookings WHERE plate_no IS NOT NULL
          AND ((visit_start &gt;= #{start} AND visit_start &lt; #{end}) OR status = 'ARRIVED')
          <if test="hostOnly != null">AND host_user_id = #{hostOnly}</if>
      ) t LEFT JOIN parking_sessions s ON s.plate_no = t.plate_no AND s.left_at IS NULL
      WHERE <if test="plate != null">position(#{plate} in t.plate_no) &gt; 0 OR</if>
        position(lower(#{q}) in lower(t.owner)) &gt; 0
      GROUP BY t.plate_no ORDER BY 5 DESC NULLS LAST, 1 LIMIT 20</script>""")
  List<FoundVehicle> findVehicles(@Param("q") String keyword, @Param("plate") String plate,
      @Param("start") OffsetDateTime start, @Param("end") OffsetDateTime end, @Param("hostOnly") Long hostOnly);

  // ———— 访客预约 ————

  record BookingFilter(String keyword, String plate, BookingStatus status, OffsetDateTime startAt, OffsetDateTime endAt,
      Long hostOnly) {}

  record BookingRow(Long id, String bookingNo, String visitorName, String visitorPhone, String company, Long hostUserId,
      String hostName, String reason, String plateNo, OffsetDateTime visitStart, OffsetDateTime visitEnd,
      BookingStatus status, String rejectReason, PermitStatus permitStatus, ParkingStatus parkingStatus, Long spaceId,
      String spaceNo, OffsetDateTime arrivedAt, OffsetDateTime leftAt, Boolean vehicleInPark, Boolean vehicleCame) {}

  record StatusCount(BookingStatus status, Integer total) {}

  /** 最后一列 todo 只用来排序：先待审批，再已审批、已到访，同状态按时间。 */
  String BOOKING = """
      SELECT b.id, b.booking_no, b.visitor_name, b.visitor_phone, b.company, b.host_user_id, b.host_name_snapshot, b.reason,
        b.plate_no, b.visit_start, b.visit_end, b.status, b.reject_reason, coalesce(p.status, 'NOT_ISSUED') AS permit_status,
        b.parking_status, b.parking_space_id, s.space_no, b.arrived_at, b.left_at,
        EXISTS (SELECT 1 FROM parking_sessions c WHERE c.booking_id = b.id AND c.left_at IS NULL) AS vehicle_in_park,
        EXISTS (SELECT 1 FROM parking_sessions c WHERE c.booking_id = b.id) AS vehicle_came,
        (CASE b.status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'ARRIVED' THEN 2 ELSE 3 END) * 1e11
          + extract(epoch FROM b.visit_start) AS todo
      FROM visitor_bookings b LEFT JOIN visitor_permits p ON p.booking_id = b.id
        LEFT JOIN parking_spaces s ON s.id = b.parking_space_id
      """;
  String BOOKING_WHERE = """
      <where>
        <if test="f.keyword != null">AND (position(lower(#{f.keyword}) in lower(b.visitor_name)) &gt; 0
          OR position(lower(#{f.keyword}) in lower(coalesce(b.company, ''))) &gt; 0
          OR position(lower(#{f.keyword}) in lower(b.host_name_snapshot)) &gt; 0
          <if test="f.plate != null">OR position(#{f.plate} in b.plate_no) &gt; 0</if>)</if>
        <if test="f.status != null">AND b.status = #{f.status}</if>
        <if test="f.startAt != null">AND b.visit_start &gt;= #{f.startAt}</if>
        <if test="f.endAt != null">AND b.visit_start &lt; #{f.endAt}</if>
        <if test="f.hostOnly != null">AND b.host_user_id = #{f.hostOnly}</if>
      </where>""";

  @Select("<script>SELECT * FROM (" + BOOKING + BOOKING_WHERE + ") t</script>")
  Page<BookingRow> bookings(Page<BookingRow> page, @Param("f") BookingFilter f);

  @Select("<script>SELECT b.status, count(*)::int AS total FROM visitor_bookings b" + BOOKING_WHERE
      + " GROUP BY b.status</script>")
  List<StatusCount> bookingCounts(@Param("f") BookingFilter f);

  @Select(BOOKING + "WHERE b.id = #{id}")
  BookingRow booking(@Param("id") long id);

  /** 审批、补登记前先锁住，两个人同时点只有一个成功。 */
  @Select(BOOKING + "WHERE b.id = #{id} FOR UPDATE OF b")
  BookingRow lockBooking(@Param("id") long id);

  @Select("SELECT booking_id FROM visitor_permits WHERE qr_token_hash = #{hash}")
  Long bookingByToken(@Param("hash") String hash);

  /** 按车牌找当天的预约。 */
  @Select("""
      SELECT id FROM visitor_bookings WHERE plate_no = #{plate} AND status IN ('APPROVED', 'ARRIVED')
        AND visit_start >= #{start} AND visit_start < #{end}
      ORDER BY abs(extract(epoch FROM visit_start - #{at}::timestamptz)) LIMIT 1""")
  Long bookingByPlate(@Param("plate") String plateNo, @Param("start") OffsetDateTime start,
      @Param("end") OffsetDateTime end, @Param("at") OffsetDateTime at);

  @Select("SELECT id FROM visitor_bookings WHERE idempotency_key = #{key}")
  Long bookingByKey(@Param("key") String key);

  @Select("SELECT coalesce(max(substring(booking_no from 13)::int), 0) FROM visitor_bookings WHERE booking_no LIKE #{prefix} || '%'")
  int lastBookingSeq(@Param("prefix") String prefix);

  @Options(useGeneratedKeys = true, keyProperty = "id", keyColumn = "id")
  @Insert("""
      INSERT INTO visitor_bookings (booking_no, visitor_name, visitor_phone, company, host_user_id, host_name_snapshot,
        host_dept_snapshot, reason, plate_no, visit_start, visit_end, idempotency_key)
      VALUES (#{bookingNo}, #{visitorName}, #{visitorPhone}, #{company}, #{hostUserId}, #{hostName}, #{hostDept}, #{reason},
        #{plateNo}, #{visitStart}, #{visitEnd}, #{idempotencyKey})""")
  void insertBooking(NewBooking b);

  class NewBooking {
    public Long id;
    public String bookingNo;
    public String visitorName;
    public String visitorPhone;
    public String company;
    public long hostUserId;
    public String hostName;
    public String hostDept;
    public String reason;
    public String plateNo;
    public OffsetDateTime visitStart;
    public OffsetDateTime visitEnd;
    public String idempotencyKey;
  }

  @Update("""
      UPDATE visitor_bookings SET status = 'APPROVED', approved_by = #{by}, approved_at = now(), updated_at = now()
      WHERE id = #{id} AND status = 'PENDING'""")
  int approve(@Param("id") long id, @Param("by") long by);

  @Update("""
      UPDATE visitor_bookings SET status = 'REJECTED', approved_by = #{by}, approved_at = now(), reject_reason = #{reason},
        updated_at = now() WHERE id = #{id} AND status = 'PENDING'""")
  int reject(@Param("id") long id, @Param("by") long by, @Param("reason") String reason);

  @Update("""
      UPDATE visitor_bookings SET parking_space_id = #{spaceId}, parking_status = 'ASSIGNED', updated_at = now()
      WHERE id = #{id}""")
  void assignSpace(@Param("id") long id, @Param("spaceId") long spaceId);

  @Update("UPDATE visitor_bookings SET parking_status = 'RELEASED', updated_at = now() WHERE id = #{id} AND parking_status = 'ASSIGNED'")
  int releaseSpace(@Param("id") long id);

  @Update("""
      UPDATE visitor_bookings SET status = 'ARRIVED', arrived_at = #{at}, updated_at = now()
      WHERE id = #{id} AND status = 'APPROVED'""")
  int arrive(@Param("id") long id, @Param("at") OffsetDateTime at);

  @Update("""
      UPDATE visitor_bookings SET status = 'LEFT', left_at = #{at}, updated_at = now()
      WHERE id = #{id} AND status = 'ARRIVED' AND arrived_at < #{at}""")
  int leave(@Param("id") long id, @Param("at") OffsetDateTime at);

  /** 入园记录来得比离园晚时，找出已经存好的离园时间。 */
  @Select("""
      SELECT min(passed_at) FROM access_records WHERE booking_id = #{id} AND subject_type = 'PERSON' AND direction = 'OUT'
        AND result <> 'DENIED' AND passed_at > #{after}""")
  OffsetDateTime firstOutAfter(@Param("id") long id, @Param("after") OffsetDateTime after);

  /** 发或重发临时权限。只存通行码的哈希，旧码随即失效。 */
  @Insert("""
      INSERT INTO visitor_permits (booking_id, status, qr_token_hash, valid_from, valid_to)
      SELECT id, 'ACTIVE', #{hash}, visit_start, visit_end FROM visitor_bookings WHERE id = #{id}
      ON CONFLICT (booking_id) DO UPDATE SET status = 'ACTIVE', qr_token_hash = excluded.qr_token_hash, updated_at = now()""")
  void issuePermit(@Param("id") long bookingId, @Param("hash") String hash);

  @Update("""
      UPDATE visitor_permits SET status = 'REVOKED', revoked_at = now(), revoke_reason = #{reason}, updated_at = now()
      WHERE booking_id = #{id} AND status = 'ACTIVE'""")
  void revokePermit(@Param("id") long bookingId, @Param("reason") String reason);

  /** 预约当天过完还没入园的。 */
  @Select("SELECT id FROM visitor_bookings WHERE status = 'APPROVED' AND visit_start < #{today} ORDER BY id LIMIT 500 FOR UPDATE SKIP LOCKED")
  List<Long> notArrived(@Param("today") OffsetDateTime today);

  @Update("UPDATE visitor_bookings SET status = 'NO_SHOW', updated_at = now() WHERE id = #{id} AND status = 'APPROVED'")
  int noShow(@Param("id") long id);

  @Update("""
      UPDATE visitor_permits SET status = 'REVOKED', revoked_at = now(), revoke_reason = '已到期', updated_at = now()
      WHERE status = 'ACTIVE' AND valid_to < now()""")
  int revokeExpired();
}
