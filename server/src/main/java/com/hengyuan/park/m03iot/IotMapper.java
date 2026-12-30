package com.hengyuan.park.m03iot;

import com.hengyuan.park.m03iot.Codes.CommandStatus;
import com.hengyuan.park.m03iot.Codes.DisplayStatus;
import com.hengyuan.park.m03iot.Codes.Quality;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * M03 的读写。成批的数据用一个 JSON 参数传进来，再在库里展开。
 * 带 RETURNING 的写操作要用 @Select，affectData 让它按写操作处理。
 */
@Mapper
interface IotMapper {
  // ———— 收读数 ————

  record PointKey(Long id, Long deviceId, String code, String address, BigDecimal scale, Integer sampleSeconds) {}

  record Inserted(Long pointId, OffsetDateTime collectedAt) {}

  record State(Long deviceId, DisplayStatus displayStatus, OffsetDateTime lastCollectedAt) {}

  @Select("""
      <script>SELECT point_id AS id, device_id, code, source_address AS address, scale, sample_seconds FROM v_device_point
      WHERE gateway_id = #{gatewayId} AND source_address IN
      <foreach collection="addresses" item="a" open="(" separator="," close=")">#{a}</foreach></script>""")
  List<PointKey> points(@Param("gatewayId") long gatewayId, @Param("addresses") List<String> addresses);

  @Select("SELECT ensure_point_partition(#{day})")
  boolean ensurePartition(@Param("day") LocalDate day);

  String ROWS = """
      jsonb_to_recordset(#{rows}::jsonb) AS r("pointId" bigint, "deviceId" bigint, "collectedAt" timestamptz,
        "valueNum" numeric, "valueText" varchar, "quality" varchar, "live" boolean)""";

  @Select("INSERT INTO point_readings (point_id, collected_at, received_at, value_num, value_text, quality) "
      + "SELECT \"pointId\", \"collectedAt\", #{receivedAt}, \"valueNum\", \"valueText\", \"quality\" FROM " + ROWS
      + " ON CONFLICT DO NOTHING RETURNING point_id, collected_at")
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  List<Inserted> insertReadings(@Param("rows") String rows, @Param("receivedAt") OffsetDateTime receivedAt);

  /** 已经记过的也要锁一下，让重算等这批读数存完，否则会算漏。 */
  @Update("INSERT INTO point_hours_dirty (point_id, hour_start) "
      + "SELECT DISTINCT \"pointId\", date_trunc('hour', \"collectedAt\") FROM " + ROWS + " ORDER BY 1, 2 "
      + "ON CONFLICT (point_id, hour_start) DO UPDATE SET hour_start = excluded.hour_start")
  int markHours(@Param("rows") String rows);

  /** 实时值只会变新，不会变旧。 */
  @Update("INSERT INTO point_latest (point_id, device_id, value_num, value_text, quality, collected_at, received_at) "
      + "SELECT DISTINCT ON (\"pointId\") \"pointId\", \"deviceId\", \"valueNum\", \"valueText\", \"quality\", \"collectedAt\", #{receivedAt} FROM "
      + ROWS + " WHERE \"live\" ORDER BY \"pointId\", \"collectedAt\" DESC"
      + """
       ON CONFLICT (point_id) DO UPDATE SET device_id = excluded.device_id, value_num = excluded.value_num,
        value_text = excluded.value_text, quality = excluded.quality, collected_at = excluded.collected_at,
        received_at = excluded.received_at, updated_at = now()
      WHERE excluded.collected_at > point_latest.collected_at""")
  int saveLatest(@Param("rows") String rows, @Param("receivedAt") OffsetDateTime receivedAt);

  /** 有真读数的设备改成在线。返回显示状态变了的。 */
  @Select("WITH seen AS (SELECT \"deviceId\" AS device_id, max(\"collectedAt\") AS at FROM " + ROWS
      + " WHERE \"live\" AND \"quality\" <> 'MISSING' GROUP BY 1)," + """
       old AS (SELECT s.device_id, s.display_status FROM device_states s JOIN seen USING (device_id)),
      up AS (
        INSERT INTO device_states AS s (device_id, gateway_id, connection, display_status, last_collected_at)
        SELECT device_id, #{gatewayId}, 'ONLINE', 'ONLINE', at FROM seen ORDER BY device_id
        ON CONFLICT (device_id) DO UPDATE SET gateway_id = excluded.gateway_id, connection = 'ONLINE',
          display_status = device_display_status('ONLINE', s.open_alarm_count, s.open_repair_count),
          last_collected_at = greatest(s.last_collected_at, excluded.last_collected_at), updated_at = now()
        RETURNING s.device_id, s.display_status, s.last_collected_at)
      SELECT up.device_id, up.display_status, up.last_collected_at FROM up LEFT JOIN old USING (device_id)
      WHERE old.display_status IS DISTINCT FROM up.display_status""")
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  List<State> markOnline(@Param("rows") String rows, @Param("gatewayId") long gatewayId);

  // ———— 在线状态 ————

  @Update("""
      UPDATE gateways SET last_seen_at = #{at}, online = true,
        online_since = CASE WHEN online THEN online_since ELSE #{at} END, updated_at = now() WHERE id = #{id}""")
  int gatewaySeen(@Param("id") long id, @Param("at") OffsetDateTime at);

  @Update("UPDATE gateways SET online = false, updated_at = now() WHERE online AND last_seen_at < now() - interval '3 minutes'")
  int closeSilentGateways();

  /** signalNo 是正在报的掉线告警，没报是 null。 */
  record GatewayAlarm(Long id, String code, String name, boolean isOver, OffsetDateTime lastSeenAt, String signalNo, int deviceCount) {}

  /** 该报掉线或该报恢复的网关。从没连上过的不报。 */
  @Select("""
      SELECT g.id, g.code, g.name, (g.online OR g.deleted_at IS NOT NULL) AS is_over, g.last_seen_at, g.offline_signal_no AS signal_no,
        (SELECT count(DISTINCT p.device_id)::int FROM v_device_point p WHERE p.gateway_id = g.id) AS device_count
      FROM gateways g WHERE CASE WHEN g.online OR g.deleted_at IS NOT NULL THEN g.offline_signal_no IS NOT NULL
        ELSE g.last_seen_at IS NOT NULL END ORDER BY g.id FOR UPDATE""")
  List<GatewayAlarm> gatewayAlarms();

  @Update("UPDATE gateways SET offline_signal_no = #{no,jdbcType=VARCHAR}, updated_at = now() WHERE id = #{id}")
  int setGatewayAlarm(@Param("id") long id, @Param("no") String no);

  /**
   * 网关不在线的设备改成未知；网关在线、设备自己 3 个采集周期（至少 3 分钟）没数据的改成离线。
   * 网关刚恢复时先等一等，不马上判离线。
   */
  @Select("""
      WITH now_is AS (
        SELECT s.device_id, s.display_status AS old_status,
          CASE WHEN g.deleted_at IS NOT NULL OR NOT g.online THEN 'UNKNOWN'
               WHEN greatest(s.last_collected_at, g.online_since) < now() - make_interval(secs => greatest(180, 3 * coalesce(p.period, 60)))
                 THEN 'OFFLINE'
               ELSE s.connection END AS conn
        FROM device_states s JOIN gateways g ON g.id = s.gateway_id
          LEFT JOIN (SELECT device_id, min(sample_seconds) AS period FROM v_device_point GROUP BY device_id) p
            ON p.device_id = s.device_id),
      up AS (
        UPDATE device_states s SET connection = n.conn,
          display_status = device_display_status(n.conn, s.open_alarm_count, s.open_repair_count), updated_at = now()
        FROM now_is n WHERE n.device_id = s.device_id AND s.connection <> n.conn
        RETURNING s.device_id, s.display_status, s.last_collected_at, n.old_status)
      SELECT device_id, display_status, last_collected_at FROM up WHERE display_status <> old_status""")
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  List<State> refreshConnections();

  @Select("""
      WITH old AS (SELECT display_status FROM device_states WHERE device_id = #{deviceId}),
      up AS (
        INSERT INTO device_states AS s (device_id, open_alarm_count, open_repair_count, display_status)
        VALUES (#{deviceId}, greatest(0, #{alarms}), greatest(0, #{repairs}),
          device_display_status('UNKNOWN', greatest(0, #{alarms}), greatest(0, #{repairs})))
        ON CONFLICT (device_id) DO UPDATE SET
          open_alarm_count = greatest(0, s.open_alarm_count + #{alarms}),
          open_repair_count = greatest(0, s.open_repair_count + #{repairs}),
          display_status = device_display_status(s.connection, greatest(0, s.open_alarm_count + #{alarms}),
            greatest(0, s.open_repair_count + #{repairs})), updated_at = now()
        RETURNING s.device_id, s.display_status, s.last_collected_at)
      SELECT * FROM up WHERE display_status IS DISTINCT FROM (SELECT display_status FROM old)""")
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  State changeCounts(@Param("deviceId") long deviceId, @Param("alarms") int alarms, @Param("repairs") int repairs);

  // ———— 小时汇总 ————

  record Hour(Long pointId, OffsetDateTime hourStart) {}

  @Select("""
      WITH todo AS (
        DELETE FROM point_hours_dirty d USING (SELECT point_id, hour_start FROM point_hours_dirty
          ORDER BY point_id, hour_start LIMIT 5000 FOR UPDATE) x
        WHERE d.point_id = x.point_id AND d.hour_start = x.hour_start RETURNING d.point_id, d.hour_start)
      SELECT point_id, hour_start FROM todo ORDER BY 1, 2""")
  @Options(flushCache = Options.FlushCachePolicy.TRUE)
  List<Hour> takeDirtyHours();

  /** @param hours [{pointId, hourStart}] */
  @Update("""
      INSERT INTO point_hourly (point_id, hour_start, avg_value, min_value, max_value, last_value, good_count, expected_count)
      SELECT p.point_id, t."hourStart", r.avg_value, r.min_value, r.max_value, r.last_value, r.good_count,
        greatest(1, 3600 / greatest(1, p.sample_seconds))
      FROM jsonb_to_recordset(#{hours}::jsonb) AS t("pointId" bigint, "hourStart" timestamptz)
        JOIN v_device_point p ON p.point_id = t."pointId" CROSS JOIN LATERAL (
        SELECT avg(value_num) AS avg_value, min(value_num) AS min_value, max(value_num) AS max_value,
          (array_agg(value_num ORDER BY collected_at DESC) FILTER (WHERE value_num IS NOT NULL))[1] AS last_value,
          count(*) FILTER (WHERE quality = 'GOOD')::int AS good_count
        FROM point_readings WHERE point_id = p.point_id AND collected_at >= t."hourStart"
          AND collected_at < t."hourStart" + interval '1 hour') r
      ON CONFLICT (point_id, hour_start) DO UPDATE SET avg_value = excluded.avg_value, min_value = excluded.min_value,
        max_value = excluded.max_value, last_value = excluded.last_value, good_count = excluded.good_count,
        expected_count = excluded.expected_count, updated_at = now()""")
  int saveHours(@Param("hours") String hours);

  @Select("SELECT count(*) FROM point_hours_dirty")
  int dirtyHours();

  // ———— 查 ————

  record LatestPoint(Long pointId, String code, String name, BigDecimal value, String text, String unit, Quality quality,
      OffsetDateTime collectedAt, BigDecimal normalMin, BigDecimal normalMax) {}

  @Select("""
      SELECT p.point_id, p.code, p.name, l.value_num AS value, l.value_text AS text, p.unit,
        coalesce(l.quality, 'MISSING') AS quality, l.collected_at, p.normal_min, p.normal_max
      FROM v_device_point p LEFT JOIN point_latest l ON l.point_id = p.point_id
      WHERE p.device_id = #{deviceId} ORDER BY p.point_id""")
  List<LatestPoint> latest(@Param("deviceId") long deviceId);

  @Select("SELECT device_id, display_status, last_collected_at FROM device_states WHERE device_id = #{deviceId}")
  State state(@Param("deviceId") long deviceId);

  record PointInfo(Long id, String unit, Integer sampleSeconds) {}

  record HourRow(String name, OffsetDateTime time, BigDecimal avg, BigDecimal min, BigDecimal max, String unit, Quality quality) {}

  /** 一台设备各测点最近 24 小时，每小时一行，没数的小时值是空的。开关、模式这类状态不求平均，不导。 */
  @Select("""
      SELECT p.name, t.time, h.avg_value AS avg, h.min_value AS min, h.max_value AS max, p.unit,
        CASE WHEN h.avg_value IS NULL THEN 'MISSING' WHEN h.good_count = 0 THEN 'FILLED' ELSE 'GOOD' END AS quality
      FROM v_device_point p
        CROSS JOIN generate_series(date_trunc('hour', now()) - interval '24 hours', now(), interval '1 hour') AS t(time)
        LEFT JOIN point_hourly h ON h.point_id = p.point_id AND h.hour_start = t.time
      WHERE p.device_id = #{deviceId}
        AND p.code NOT IN ('switch','door_open','video_online','ALARM','ARMED','mode','fan_speed')
      ORDER BY p.point_id, t.time""")
  List<HourRow> dayHours(@Param("deviceId") long deviceId);

  @Select("SELECT point_id AS id, unit, sample_seconds FROM v_device_point WHERE point_id = #{id}")
  PointInfo point(@Param("id") long id);

  record Bucket(OffsetDateTime time, BigDecimal avg, BigDecimal min, BigDecimal max, Quality quality) {}

  String QUALITY = """
      CASE WHEN count(value_num) = 0 THEN 'MISSING' WHEN bool_or(quality = 'FILLED') THEN 'FILLED'
        WHEN bool_or(quality = 'SPIKE_FIXED') THEN 'SPIKE_FIXED' ELSE 'GOOD' END""";

  @Select("SELECT date_bin(make_interval(secs => #{step}), collected_at, #{startAt}) AS time, avg(value_num) AS avg, "
      + "min(value_num) AS min, max(value_num) AS max, " + QUALITY + " AS quality FROM point_readings "
      + "WHERE point_id = #{pointId} AND collected_at >= #{startAt} AND collected_at < #{endAt} GROUP BY 1 ORDER BY 1")
  List<Bucket> minutes(@Param("pointId") long pointId, @Param("startAt") OffsetDateTime startAt,
      @Param("endAt") OffsetDateTime endAt, @Param("step") int step);

  @Select("""
      SELECT hour_start AS time, avg_value AS avg, min_value AS min, max_value AS max,
        CASE WHEN avg_value IS NULL THEN 'MISSING' WHEN good_count = 0 THEN 'FILLED' ELSE 'GOOD' END AS quality
      FROM point_hourly WHERE point_id = #{pointId} AND hour_start >= #{startAt} AND hour_start < #{endAt}
      ORDER BY hour_start""")
  List<Bucket> hours(@Param("pointId") long pointId, @Param("startAt") OffsetDateTime startAt,
      @Param("endAt") OffsetDateTime endAt);

  record SubsystemView(String code, String name, String vendor, int deviceCount, int onlineCount, BigDecimal onlineRatePct,
      Boolean gatewayOnline, OffsetDateTime lastSeenAt) {}

  @Select("""
      SELECT s.code, s.name, s.vendor, coalesce(d.total, 0) AS device_count, coalesce(d.online, 0) AS online_count,
        CASE WHEN d.reported THEN round(100.0 * d.online / d.total, 1) END AS online_rate_pct, g.online AS gateway_online, g.last_seen_at
      FROM subsystems s
        LEFT JOIN (SELECT subsystem_id, count(*)::int AS total, count(*) FILTER (WHERE connection = 'ONLINE')::int AS online,
            bool_or(connection <> 'UNKNOWN') AS reported
          FROM v_device_state GROUP BY 1) d ON d.subsystem_id = s.id
        LEFT JOIN (SELECT subsystem_id, bool_and(online) AS online, max(last_seen_at) AS last_seen_at
          FROM gateways WHERE deleted_at IS NULL GROUP BY 1) g ON g.subsystem_id = s.id
      WHERE s.enabled ORDER BY s.id""")
  List<SubsystemView> subsystems();

  // ———— 指令 ————

  record Target(Long id, String assetNo, String pointCode, String name, String category, String subsystemCode,
      Boolean controllable, Long gatewayId, String gatewayCode, Boolean gatewayOnline) {}

  /** 设备归哪个网关看测点配置；几个网关都有时，用最近上报的那个。 */
  String TARGET = """
      SELECT d.device_id AS id, d.asset_no, d.point_code, d.name, d.category, d.subsystem_code, d.controllable,
        g.id AS gateway_id, g.code AS gateway_code, g.online AS gateway_online
      FROM v_device_state d LEFT JOIN device_states s ON s.device_id = d.device_id
        LEFT JOIN LATERAL (SELECT g.* FROM gateways g JOIN v_device_point p ON p.gateway_id = g.id
          WHERE p.device_id = d.device_id AND g.deleted_at IS NULL
          ORDER BY (g.id = s.gateway_id) DESC NULLS LAST, g.id LIMIT 1) g ON true
      """;

  @Select(TARGET + "WHERE d.device_id = #{deviceId}")
  Target target(@Param("deviceId") long deviceId);

  @Select(TARGET + "WHERE d.point_code = #{pointCode}")
  Target targetByPoint(@Param("pointCode") String pointCode);

  record CommandRow(Long id, String commandNo, Long deviceId, String deviceName, String command, String params, String reason,
      CommandStatus status, String requestedByName, OffsetDateTime sentAt, OffsetDateTime ackedAt, String failReason,
      String sourceType, Long sourceId, Long gatewayId, String idempotencyKey, OffsetDateTime createdAt) {}

  @Select("SELECT nextval('device_command_no_seq')")
  @Options(flushCache = Options.FlushCachePolicy.TRUE, useCache = false)
  long nextCommandNo();

  @Update("""
      INSERT INTO device_commands (command_no, device_id, gateway_id, command, params, reason, requested_by,
        requested_by_snapshot, source_type, source_id, idempotency_key)
      VALUES (#{no}, #{deviceId}, #{gatewayId}, #{command}, #{params,jdbcType=VARCHAR}::jsonb, #{reason}, #{userId}, #{userName},
        #{sourceType,jdbcType=VARCHAR}, #{sourceId,jdbcType=BIGINT}, #{key}) ON CONFLICT (idempotency_key) DO NOTHING""")
  int insertCommand(@Param("no") String no, @Param("deviceId") long deviceId, @Param("gatewayId") long gatewayId,
      @Param("command") String command, @Param("params") String params, @Param("reason") String reason,
      @Param("userId") long userId, @Param("userName") String userName, @Param("sourceType") String sourceType,
      @Param("sourceId") Long sourceId, @Param("key") String key);

  String COMMAND = """
      SELECT c.id, c.command_no, c.device_id, d.name AS device_name, c.command, c.params::text AS params, c.reason, c.status,
        c.requested_by_snapshot AS requested_by_name, c.sent_at, c.acked_at, c.fail_reason, c.source_type, c.source_id,
        c.gateway_id, c.idempotency_key, c.created_at
      FROM device_commands c LEFT JOIN devices d ON d.id = c.device_id
      """;

  @Select(COMMAND + "WHERE c.command_no = #{no}")
  CommandRow command(@Param("no") String no);

  @Select(COMMAND + "WHERE c.idempotency_key = #{key}")
  CommandRow commandByKey(@Param("key") String key);

  @Select(COMMAND + "WHERE c.device_id = #{deviceId} ORDER BY c.id DESC LIMIT #{size}")
  List<CommandRow> recentCommands(@Param("deviceId") long deviceId, @Param("size") int size);

  @Update("UPDATE device_commands SET status = 'SENT', sent_at = now(), updated_at = now() WHERE command_no = #{no} AND status = 'PENDING'")
  int markSent(@Param("no") String no);

  /** 只有还没结果的能改，所以结果只会定一次。回执可能比“已下发”先到。 */
  @Update("""
      UPDATE device_commands SET status = #{status}, fail_reason = #{reason,jdbcType=VARCHAR},
        sent_at = CASE WHEN #{acked} THEN coalesce(sent_at, now()) ELSE sent_at END,
        acked_at = CASE WHEN #{acked} THEN now() END, updated_at = now()
      WHERE command_no = #{no} AND status IN ('PENDING','SENT')""")
  int finish(@Param("no") String no, @Param("status") CommandStatus status, @Param("reason") String reason,
      @Param("acked") boolean acked);

  record Stale(String commandNo, CommandStatus status) {}

  @Select("""
      SELECT command_no, status FROM device_commands WHERE status IN ('PENDING','SENT')
        AND coalesce(sent_at, created_at) < now() - make_interval(secs => #{seconds}) ORDER BY id LIMIT 200""")
  List<Stale> staleCommands(@Param("seconds") int seconds);
}
