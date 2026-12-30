package com.hengyuan.park.m04event;

import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.annotation.Version;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.db.BaseEntity;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import com.hengyuan.park.m04event.Enums.*;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M04 的表和查询。 */
final class Tables {
  private Tables() {}

  @TableName("events")
  static class Event extends BaseEntity {
    public String eventNo;
    public String title;
    public Category category;
    public Level level;
    public Source source;
    public Status status;
    public String dedupKey;
    public Integer signalCount;
    public Long deviceId;
    public Long buildingId;
    public Long floorId;
    public Long roomId;
    public String deviceNameSnapshot;
    public String assetNoSnapshot;
    public String buildingNameSnapshot;
    public String floorNameSnapshot;
    public String roomNameSnapshot;
    public BigDecimal triggerValueSnapshot;
    public BigDecimal thresholdSnapshot;
    public String unitSnapshot;
    public Integer ruleVersionSnapshot;
    public Long assigneeId;
    public String assigneeNameSnapshot;
    public String assigneeDeptSnapshot;
    public OffsetDateTime occurredAt;
    public OffsetDateTime dispatchedAt;
    public OffsetDateTime handledAt;
    public OffsetDateTime reviewedAt;
    public Long reviewedBy;
    public String reviewComment;
    public OffsetDateTime archivedAt;
    public Long archivedBy;
    public String handleResult;
    public CloseType closeType;
    public String falseAlarmReason;
    public Integer returnCount;
    @Version public Integer version;
    public String idempotencyKey;

    /** 例：1号配电房 1F 变压器室 */
    String place() {
      return String.join(" ", java.util.stream.Stream.of(buildingNameSnapshot, floorNameSnapshot, roomNameSnapshot)
          .filter(java.util.Objects::nonNull).toList());
    }
  }

  @TableName("event_analyses")
  static class Analysis extends BaseEntity {
    public Long eventId;
    public Integer version;
    public Risk riskLevel;
    public BigDecimal riskScore;
    public String summary;
    public String causes;
    public String suggestions;
    public AnalysisSource source;
    public Long modelId;
    public String modelNameSnapshot;
    public Long confirmedBy;
    public OffsetDateTime confirmedAt;
  }

  @TableName("event_timelines")
  static class Timeline extends BaseEntity {
    public Long eventId;
    public Status fromStatus;
    public Status toStatus;
    public String action;
    public String content;
    public Long operatorId;
    public String operatorNameSnapshot;
    public OffsetDateTime happenedAt;
  }

  @TableName("event_linkages")
  static class Linkage extends BaseEntity {
    public Long eventId;
    public String action;
    public String targetName;
    public Long deviceId;
    public LinkageStatus status;
    public OffsetDateTime executedAt;
    public String failReason;
  }

  @TableName("event_rules")
  static class Rule extends SoftDeleteEntity {
    public String name;
    public Category category;
    public Level level;
    public String condition;
    public Integer durationSeconds;
    public Boolean enabled;
    @Version public Integer version;
  }

  /** 某类设备有哪些测点，建规则时选。 */
  record PointOption(String category, String code, String name, String unit) {}

  @TableName("notifications")
  static class Notification extends BaseEntity {
    public String bizType;
    public Long bizId;
    public Long receiverId;
    public String receiverNameSnapshot;
    public Channel channel;
    public String title;
    public String content;
    public String status;
    public OffsetDateTime sentAt;
    public OffsetDateTime readAt;
    public String failReason;
  }

  @Mapper
  interface EventMapper extends BaseMapper<Event> {
    @Select("SELECT * FROM events WHERE id = #{id} FOR UPDATE")
    Event lock(@Param("id") long id);

    @Select("SELECT * FROM events WHERE dedup_key = #{key} AND status <> 'ARCHIVED' FOR UPDATE")
    Event lockOpen(@Param("key") String key);

    /** 新建事件排队：合并重复告警、取编号都靠它，提交后自动放开。 */
    @Select("SELECT count(pg_advisory_xact_lock(4004))::int")
    int queue();

    /** 当天最大的序号。要先 queue()。 */
    @Select("SELECT coalesce(max(substr(event_no, length(#{prefix}) + 1)::int), 0) FROM events WHERE event_no LIKE #{prefix} || '%'")
    int lastNo(@Param("prefix") String prefix);

    /** 又来一条同样的告警。不动 version，免得值班员正在填的内容提交不了。 */
    @Update("UPDATE events SET signal_count = signal_count + 1, level = #{level}, updated_at = now() WHERE id = #{id}")
    int merge(@Param("id") long id, @Param("level") Level level);
  }

  @Mapper
  interface SignalMapper {
    @Insert("""
        INSERT INTO alarm_signals (source, source_signal_no, device_id, rule_id, content, value_num, threshold_num, unit,
          occurred_at, received_at)
        VALUES (#{s.source}, #{s.signalNo}, #{s.deviceId}, #{ruleId}, #{s.content}, #{s.value}, #{s.threshold}, #{s.unit},
          #{s.occurredAt}, now())
        ON CONFLICT (source, source_signal_no) DO NOTHING""")
    int insert(@Param("s") com.hengyuan.park.common.contract.AlarmReporter.Signal s, @Param("ruleId") Long ruleId);

    @Update("UPDATE alarm_signals SET event_id = #{eventId}, updated_at = now() WHERE source = #{source} AND source_signal_no = #{no}")
    int attach(@Param("source") String source, @Param("no") String no, @Param("eventId") long eventId);

    /** 归档后重新报过的，前几条编号只有末尾的数字不同，一起算恢复。 */
    @Update("""
        UPDATE alarm_signals SET recovered_at = #{at}, updated_at = now()
        WHERE source = #{source} AND recovered_at IS NULL
          AND (source_signal_no = #{no} OR starts_with(source_signal_no, substring(#{no} FROM '^(.+-)[0-9]+$')))""")
    int recover(@Param("source") String source, @Param("no") String no, @Param("at") OffsetDateTime at);

    @Select("SELECT source_signal_no FROM alarm_signals WHERE source = 'M04' AND rule_id = #{ruleId} AND recovered_at IS NULL ORDER BY id DESC")
    List<String> unrecoveredOf(@Param("ruleId") long ruleId);

    @Select("SELECT event_id FROM alarm_signals WHERE source = #{source} AND source_signal_no = #{no}")
    Long eventId(@Param("source") String source, @Param("no") String no);

    record SnapshotRow(Long fileId, String box, String cameraName, OffsetDateTime capturedAt) {}

    /** 识别出这个事件时的抓拍图。同一件事反复报会有很多张，只取第一张和最近 11 张。 */
    @Select("""
        SELECT file_id, box, camera_name, captured_at FROM (
          SELECT r.file_id, r.box::text AS box, r.camera_name, r.captured_at,
            row_number() OVER (ORDER BY r.captured_at, r.file_id) AS first_no,
            row_number() OVER (ORDER BY r.captured_at DESC, r.file_id DESC) AS last_no
          FROM alarm_signals s JOIN v_recognition_snapshots r ON r.signal_no = s.source_signal_no
          WHERE s.source = 'M08' AND s.event_id = #{eventId}) t
        WHERE first_no = 1 OR last_no <= 11 ORDER BY first_no""")
    List<SnapshotRow> snapshots(@Param("eventId") long eventId);

    /** 每次告警的时间和数值，新的在前，最多 20 条。 */
    @Select("""
        SELECT occurred_at, value_num AS value, unit, recovered_at FROM alarm_signals
        WHERE event_id = #{eventId} ORDER BY occurred_at DESC, id DESC LIMIT 20""")
    List<Views.SignalView> ofEvent(@Param("eventId") long eventId);

    /** 触发告警的测点现在的读数，超过 10 分钟没有新读数返回 null。 */
    @Select("""
        SELECT v.value_num FROM alarm_signals s JOIN v_point_value v ON v.collected_at > now() - interval '10 minutes'
            AND v.point_id = substring(s.source_signal_no FROM '^R[0-9]+-P([0-9]+)-')::bigint
        WHERE s.event_id = #{eventId} AND s.source = 'M04' ORDER BY s.id DESC LIMIT 1""")
    BigDecimal currentValue(@Param("eventId") long eventId);

    /** 这个事件还有几条告警没恢复。 */
    @Select("SELECT count(*)::int FROM alarm_signals WHERE event_id = #{eventId} AND recovered_at IS NULL")
    int active(@Param("eventId") long eventId);

    /** 告警没恢复、事件却归档了，返回归档时间。 */
    @Select("""
        SELECT e.archived_at FROM alarm_signals s JOIN events e ON e.id = s.event_id
        WHERE s.source = #{source} AND s.source_signal_no = #{no} AND s.recovered_at IS NULL AND e.status = 'ARCHIVED'""")
    OffsetDateTime archivedAt(@Param("source") String source, @Param("no") String no);

    record Around(int total, int alarm, int offline) {}

    /** 事件所在房间、楼层或楼栋现在的设备。 */
    @Select("""
        <script>
        SELECT count(*)::int AS total, (count(*) FILTER (WHERE display_status = 'ALARM'))::int AS alarm,
          (count(*) FILTER (WHERE display_status = 'OFFLINE'))::int AS offline
        FROM v_device_state WHERE
        <choose><when test="roomId != null">room_id = #{roomId}</when>
          <when test="floorId != null">floor_id = #{floorId}</when>
          <otherwise>building_id = #{buildingId}</otherwise></choose>
        </script>""")
    Around around(@Param("buildingId") Long buildingId, @Param("floorId") Long floorId, @Param("roomId") Long roomId);

    /** 还在不在告警。只看会报恢复的来源，视频识别和通行异常不算；规则停用了也不算。 */
    @Select("""
        SELECT EXISTS (SELECT 1 FROM alarm_signals s LEFT JOIN event_rules r ON r.id = s.rule_id
        WHERE s.event_id = #{eventId} AND s.recovered_at IS NULL AND s.source IN ('M04','M06','PERIMETER','GATEWAY')
          AND (s.rule_id IS NULL OR (r.enabled AND r.deleted_at IS NULL)))""")
    boolean stillActive(@Param("eventId") long eventId);

    /** 程序重启后，接着上次没恢复的告警判断，不重复报。 */
    @Select("""
        SELECT source_signal_no FROM alarm_signals WHERE source = 'M04' AND rule_id = #{ruleId}
          AND starts_with(source_signal_no, #{prefix}) AND recovered_at IS NULL ORDER BY id DESC LIMIT 1""")
    String unrecovered(@Param("ruleId") long ruleId, @Param("prefix") String prefix);
  }

  @Mapper
  interface AnalysisMapper extends BaseMapper<Analysis> {
    @Select("SELECT * FROM event_analyses WHERE event_id = #{eventId} ORDER BY version DESC LIMIT 1")
    Analysis latest(@Param("eventId") long eventId);
  }

  @Mapper
  interface TimelineMapper extends BaseMapper<Timeline> {
    @Select("SELECT * FROM event_timelines WHERE event_id = #{eventId} ORDER BY id")
    List<Timeline> of(@Param("eventId") long eventId);
  }

  @Mapper
  interface LinkageMapper extends BaseMapper<Linkage> {
    @Select("SELECT * FROM event_linkages WHERE event_id = #{eventId} ORDER BY id")
    List<Linkage> of(@Param("eventId") long eventId);
  }

  @Mapper
  interface RuleMapper extends BaseMapper<Rule> {
    @Select("""
        SELECT d.category, p.code, min(p.name) AS name, min(p.unit) AS unit
        FROM v_device_point p JOIN v_device_state d ON d.device_id = p.device_id
        GROUP BY d.category, p.code ORDER BY d.category, name, p.code""")
    List<PointOption> points();
  }

  @Mapper
  interface NotificationMapper extends BaseMapper<Notification> {
    @Insert("""
        INSERT INTO notifications (biz_type, biz_id, receiver_id, receiver_name_snapshot, channel, title, content, status, sent_at)
        VALUES (#{bizType}, #{bizId}, #{receiverId}, #{receiverNameSnapshot}, #{channel}, #{title}, #{content}, 'SENT', now())
        ON CONFLICT (biz_type, biz_id, receiver_id, channel, title) DO NOTHING""")
    int send(Notification n);
  }
}
