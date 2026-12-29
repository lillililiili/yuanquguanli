package com.hengyuan.park.m08security;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.m08security.Codes.DisplayStatus;
import com.hengyuan.park.m08security.Codes.ResultCode;
import com.hengyuan.park.m08security.Codes.ReviewResult;
import com.hengyuan.park.m08security.Codes.ViewType;
import com.hengyuan.park.m08security.Codes.ZoneStatus;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M08 的查询和写入。record 的字段顺序要和 SELECT 的列一致。 */
@Mapper
interface SecurityMapper {

  // ———— 摄像机 ————

  /** 台账里的摄像机自动登记，通道号先用点位编号。 */
  @Insert("""
      INSERT INTO cameras (device_id, channel_no)
      SELECT d.device_id, coalesce(d.point_code, d.asset_no) FROM v_device_state d
      WHERE d.category = 'CAMERA' AND NOT EXISTS (SELECT 1 FROM cameras c WHERE c.device_id = d.device_id AND c.deleted_at IS NULL)
      ON CONFLICT DO NOTHING""")
  int addCameras();

  @Update("""
      UPDATE cameras SET deleted_at = now(), updated_at = now() WHERE deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM v_device_state d WHERE d.device_id = cameras.device_id AND d.category = 'CAMERA')""")
  int removeCameras();

  record CameraRow(Long id, Long deviceId, String name, String assetNo, String location, String stream, boolean ptz,
      DisplayStatus displayStatus, String algorithms, Long openEventId, boolean live) {}

  String LOCATION = "nullif(concat_ws(' ', d.building_name, d.floor_name, d.room_name), '')";

  /** 正在告警的排最前，其次是有画面的。live 是逗号隔开的视频流名称。 */
  @Select("<script>SELECT * FROM (SELECT c.id, c.device_id, d.name, d.asset_no, " + LOCATION + " AS location," + """
          coalesce(c.stream_id, c.channel_no) AS stream, c.ptz, d.display_status,
          (SELECT string_agg(a.name, ',' ORDER BY a.id) FROM camera_algorithms x JOIN ai_algorithms a ON a.id = x.algorithm_id
            WHERE x.camera_id = c.id AND a.enabled) AS algorithms,
          e.event_id AS open_event_id, coalesce(c.stream_id, c.channel_no) = ANY(string_to_array(#{live}, ',')) AS live,
          CASE WHEN e.event_id IS NOT NULL THEN 0 WHEN coalesce(c.stream_id, c.channel_no) = ANY(string_to_array(#{live}, ',')) THEN 1
            ELSE 2 END AS wall
        FROM cameras c JOIN v_device_state d ON d.device_id = c.device_id
        LEFT JOIN LATERAL (SELECT v.event_id FROM v_events v WHERE v.device_id = c.device_id AND v.status &lt;> 'ARCHIVED'
          ORDER BY v.occurred_at DESC LIMIT 1) e ON true
        WHERE c.deleted_at IS NULL
        <if test="keyword != null">AND (position(lower(#{keyword}) in lower(d.name)) > 0 OR position(lower(#{keyword}) in lower(d.asset_no)) > 0
          OR position(lower(#{keyword}) in lower(c.channel_no)) > 0)</if>
        <if test="buildingId != null">AND d.building_id = #{buildingId}</if>
        <if test="status != null">AND d.display_status = #{status}</if>
        <if test="id != null">AND c.id = #{id}</if>
      ) t</script>""")
  Page<CameraRow> cameras(Page<CameraRow> page, @Param("keyword") String keyword, @Param("buildingId") Long buildingId,
      @Param("status") DisplayStatus status, @Param("id") Long id, @Param("live") String live);

  record Channel(Long id, Long deviceId, String name, String location, String stream) {}

  String CHANNEL = "SELECT c.id, c.device_id, d.name, " + LOCATION + " AS location, coalesce(c.stream_id, c.channel_no) AS stream "
      + "FROM cameras c JOIN v_device_state d ON d.device_id = c.device_id WHERE c.deleted_at IS NULL AND ";

  @Select(CHANNEL + "c.channel_no = #{no}")
  Channel channelByNo(@Param("no") String channelNo);

  @Select(CHANNEL + "c.id = #{id}")
  Channel channel(@Param("id") long id);

  class ViewLog {
    public Long id;
    public long userId;
    public String realName;
    public long cameraId;
    public String cameraName;
    public ViewType viewType;
    public Long eventId;
  }

  @Options(useGeneratedKeys = true, keyProperty = "id", keyColumn = "id")
  @Insert("""
      INSERT INTO video_view_logs (user_id, real_name_snapshot, camera_id, camera_name_snapshot, view_type, started_at, event_id)
      VALUES (#{userId}, #{realName}, #{cameraId}, #{cameraName}, #{viewType}, now(), #{eventId})""")
  int insertViewLog(ViewLog log);

  @Update("UPDATE video_view_logs SET ended_at = now(), updated_at = now() WHERE id = #{id} AND ended_at IS NULL")
  int endViewLog(@Param("id") long id);

  // ———— 算法 ————

  record Algorithm(Long id, String code, String name, BigDecimal threshold, boolean enabled, String cameraIds, int correctCount,
      int sampleCount, OffsetDateTime lastCapturedAt) {}

  @Select("""
      <script>SELECT a.id, a.code, a.name, a.threshold, a.enabled,
        (SELECT string_agg(x.camera_id::text, ',') FROM camera_algorithms x JOIN cameras c ON c.id = x.camera_id
          WHERE x.algorithm_id = a.id AND c.deleted_at IS NULL) AS camera_ids,
        r.correct, r.total, (SELECT max(captured_at) FROM recognition_records WHERE algorithm_id = a.id) AS last_at
      FROM ai_algorithms a LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE review_result = 'CORRECT') AS correct, count(*) AS total
        FROM recognition_records WHERE algorithm_id = a.id AND review_result IS NOT NULL) r ON true
      <if test="id != null">WHERE a.id = #{id}</if> ORDER BY a.id</script>""")
  List<Algorithm> algorithms(@Param("id") Long id);

  record AlgorithmBrief(Long id, String name, BigDecimal threshold, boolean enabled) {}

  @Select("SELECT id, name, threshold, enabled FROM ai_algorithms WHERE code = #{code}")
  AlgorithmBrief algorithmByCode(@Param("code") String code);

  @Select("SELECT EXISTS (SELECT 1 FROM camera_algorithms WHERE camera_id = #{camera} AND algorithm_id = #{algorithm})")
  boolean assigned(@Param("camera") long cameraId, @Param("algorithm") long algorithmId);

  @Update("UPDATE ai_algorithms SET enabled = #{enabled}, threshold = #{threshold}, updated_by = #{user}, updated_at = now() WHERE id = #{id}")
  int updateAlgorithm(@Param("id") long id, @Param("enabled") boolean enabled, @Param("threshold") BigDecimal threshold,
      @Param("user") long userId);

  @Delete("DELETE FROM camera_algorithms WHERE algorithm_id = #{id}")
  int clearCameras(@Param("id") long algorithmId);

  @Insert("""
      <script>INSERT INTO camera_algorithms (camera_id, algorithm_id) SELECT id, #{id} FROM cameras WHERE deleted_at IS NULL AND id IN
      <foreach collection="cameras" item="c" open="(" separator="," close=")">#{c}</foreach></script>""")
  int assignCameras(@Param("id") long algorithmId, @Param("cameras") Collection<Long> cameraIds);

  // ———— 识别记录 ————

  record Filter(String keyword, Long algorithmId, Long cameraId, ResultCode resultCode, OffsetDateTime startAt, OffsetDateTime endAt) {}

  record Recognition(Long id, OffsetDateTime capturedAt, Long cameraId, String cameraName, String location, String algorithmName,
      ResultCode resultCode, BigDecimal confidence, String box, Long snapshotFileId, Long eventId, String eventNo,
      ReviewResult reviewResult) {}

  String RECOGNITION = """
      SELECT r.id, r.captured_at, r.camera_id, r.camera_name_snapshot, r.location_snapshot, a.name AS algorithm_name, r.result_code,
        r.confidence, r.box::text AS box, r.snapshot_file_id, s.event_id, s.event_no, r.review_result
      FROM recognition_records r JOIN ai_algorithms a ON a.id = r.algorithm_id
        LEFT JOIN v_alarm_signals s ON s.source = 'M08' AND s.source_signal_no = r.source_record_no
      """;

  @Select("<script>SELECT * FROM (" + RECOGNITION + """
      <where>
        <if test="f.keyword != null">AND (position(lower(#{f.keyword}) in lower(r.camera_name_snapshot)) > 0
          OR position(lower(#{f.keyword}) in lower(coalesce(r.location_snapshot, ''))) > 0 OR s.event_no = upper(#{f.keyword}))</if>
        <if test="f.algorithmId != null">AND r.algorithm_id = #{f.algorithmId}</if>
        <if test="f.cameraId != null">AND r.camera_id = #{f.cameraId}</if>
        <if test="f.resultCode != null">AND r.result_code = #{f.resultCode}</if>
        <if test="f.startAt != null">AND r.captured_at &gt;= #{f.startAt}</if>
        <if test="f.endAt != null">AND r.captured_at &lt; #{f.endAt}</if>
      </where>) t</script>""")
  Page<Recognition> recognitions(Page<Recognition> page, @Param("f") Filter f);

  @Select(RECOGNITION + "WHERE r.id = #{id}")
  Recognition recognition(@Param("id") long id);

  class NewRecognition {
    public Long id;
    public String recordNo;
    public long cameraId;
    public long algorithmId;
    public String cameraName;
    public String location;
    public ResultCode resultCode;
    public BigDecimal confidence;
    public String box;
    public Long snapshotFileId;
    public OffsetDateTime capturedAt;
  }

  /** 同一条报两次，第二次返回 0。 */
  @Insert("""
      INSERT INTO recognition_records (source_record_no, camera_id, algorithm_id, camera_name_snapshot, location_snapshot, result_code,
        confidence, box, snapshot_file_id, captured_at, received_at)
      VALUES (#{recordNo}, #{cameraId}, #{algorithmId}, #{cameraName}, #{location}, #{resultCode}, #{confidence}, #{box}::jsonb,
        #{snapshotFileId}, #{capturedAt}, now())
      ON CONFLICT (source_record_no) DO NOTHING""")
  int insertRecognition(NewRecognition r);

  /** 这张抓拍图属于哪些事件。 */
  @Select("""
      SELECT DISTINCT s.event_id FROM recognition_records r
        JOIN v_alarm_signals s ON s.source = 'M08' AND s.source_signal_no = r.source_record_no
      WHERE r.snapshot_file_id = #{file} AND s.event_id IS NOT NULL""")
  List<Long> eventsOfSnapshot(@Param("file") long fileId);

  @Update("UPDATE recognition_records SET review_result = #{result}, reviewed_by = #{user}, updated_at = now() WHERE id = #{id}")
  int review(@Param("id") long id, @Param("result") ReviewResult result, @Param("user") long userId);

  // ———— 周界 ————

  record Zone(Long id, String code, String name, boolean armed, Long cameraId, String cameraName, ZoneStatus status,
      OffsetDateTime alarmAt, Long openEventId) {}

  @Select("""
      SELECT z.id, z.code, z.name, z.armed, c.id AS camera_id, cd.name AS camera_name,
        CASE WHEN z.alarm_signal_no IS NOT NULL THEN 'ALARM'
          ELSE CASE coalesce(d.display_status, 'UNKNOWN') WHEN 'ONLINE' THEN 'NORMAL' WHEN 'UNKNOWN' THEN 'NOT_CONNECTED'
            ELSE d.display_status END END AS status,
        z.alarm_at, e.event_id
      FROM perimeter_zones z LEFT JOIN v_device_state d ON d.device_id = z.device_id
        LEFT JOIN cameras c ON c.id = z.camera_id AND c.deleted_at IS NULL
        LEFT JOIN v_device_state cd ON cd.device_id = c.device_id
        LEFT JOIN LATERAL (SELECT v.event_id FROM v_events v WHERE v.device_id = z.device_id AND v.status <> 'ARCHIVED'
          ORDER BY v.occurred_at DESC LIMIT 1) e ON true
      WHERE z.deleted_at IS NULL ORDER BY z.code""")
  List<Zone> zones();

  record ZoneAlarm(Long id, String code, String name, boolean armed, String alarmSignalNo) {}

  @Select("SELECT id, code, name, armed, alarm_signal_no FROM perimeter_zones WHERE device_id = #{device} AND deleted_at IS NULL FOR UPDATE")
  List<ZoneAlarm> lockZones(@Param("device") long deviceId);

  @Update("UPDATE perimeter_zones SET alarm_signal_no = #{no}, alarm_at = #{at}, updated_at = now() WHERE id = #{id}")
  int setZoneAlarm(@Param("id") long id, @Param("no") String signalNo, @Param("at") OffsetDateTime at);

  @Update("UPDATE perimeter_zones SET armed = #{armed}, updated_at = now() WHERE device_id = #{device} AND armed <> #{armed} AND deleted_at IS NULL")
  int setArmed(@Param("device") long deviceId, @Param("armed") boolean armed);

  // ———— 统计 ————

  /** 摄像机都没上报过时在线数为空；一条识别结果都没收到过时识别数为空。 */
  record Summary(int cameraCount, Integer cameraOnlineCount, int algorithmEnabledCount, int algorithmCount, int zoneCount,
      int zoneArmedCount, int todayEventCount, int todayOpenEventCount, Integer todayRecognitionCount) {}

  @Select("""
      SELECT cam.total AS cameras, CASE WHEN cam.known > 0 THEN cam.online END AS cameras_online, alg.enabled AS algorithms_enabled,
        alg.total AS algorithms, zone.total AS zones, zone.armed AS zones_armed, ev.total AS events, ev.open AS events_open,
        CASE WHEN EXISTS (SELECT 1 FROM recognition_records) THEN
          (SELECT count(*) FROM recognition_records WHERE captured_at >= #{start} AND captured_at < #{end}) END AS recognitions
      FROM (SELECT count(*) AS total, count(*) FILTER (WHERE d.connection = 'ONLINE') AS online,
            count(*) FILTER (WHERE d.connection <> 'UNKNOWN') AS known
          FROM cameras c JOIN v_device_state d ON d.device_id = c.device_id WHERE c.deleted_at IS NULL) cam,
        (SELECT count(*) AS total, count(*) FILTER (WHERE enabled) AS enabled FROM ai_algorithms) alg,
        (SELECT count(*) AS total, count(*) FILTER (WHERE armed) AS armed FROM perimeter_zones WHERE deleted_at IS NULL) zone,
        (SELECT count(*) AS total, count(*) FILTER (WHERE status <> 'ARCHIVED') AS open FROM v_events
          WHERE category = 'SECURITY' AND occurred_at >= #{start} AND occurred_at < #{end}) ev""")
  Summary summary(@Param("start") OffsetDateTime start, @Param("end") OffsetDateTime end);
}
