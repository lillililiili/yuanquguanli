package com.hengyuan.park.m02asset;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.baomidou.mybatisplus.core.metadata.IPage;
import com.hengyuan.park.common.contract.DeviceDiagnosed;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import com.hengyuan.park.m02asset.AssetCodes.DeviceCategory;
import com.hengyuan.park.m02asset.AssetCodes.DisplayStatus;
import com.hengyuan.park.m02asset.DeviceMapper.Device;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** 设备、设备位置记录、测点的读写。 */
@Mapper
interface DeviceMapper extends BaseMapper<Device> {
  /** 铭牌参数是 jsonb，不放在这里，单独读写。标 ALWAYS 的清空后也要写进去。 */
  @TableName("devices")
  class Device extends SoftDeleteEntity {
    public String assetNo;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public String pointCode;
    public String name;
    public String category;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public String model;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public String manufacturer;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public String serialNo;
    public Long subsystemId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public Long buildingId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public Long floorId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public Long roomId;
    public Boolean isKey;
    public Boolean controllable;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) public LocalDate commissionedOn;
    /** 诊断模型给的，这里只读，由 setHealth 写。 */
    @TableField(insertStrategy = FieldStrategy.NEVER, updateStrategy = FieldStrategy.NEVER) public String healthNote;
    @TableField(insertStrategy = FieldStrategy.NEVER, updateStrategy = FieldStrategy.NEVER) public OffsetDateTime healthScoredAt;
  }

  record Filter(String keyword, DeviceCategory category, String subsystemCode, Long buildingId, Long floorId,
      DisplayStatus displayStatus, Boolean isKey) {}

  record DeviceRow(Long id, String assetNo, String pointCode, String name, DeviceCategory category, String model,
      String subsystemCode, String subsystemName, Long buildingId, String buildingName, Long floorId, String floorName,
      Long roomId, String roomName, Boolean isKey, Boolean controllable, DisplayStatus displayStatus,
      BigDecimal healthScore, LocalDate commissionedOn, OffsetDateTime lastMaintainedAt, String manufacturer, String serialNo) {}

  String ROW = """
      SELECT v.device_id AS id, v.asset_no, v.point_code, v.name, v.category, d.model, v.subsystem_code,
        s.name AS subsystem_name, v.building_id, v.building_name, v.floor_id, v.floor_name, v.room_id, v.room_name,
        v.is_key, v.controllable, v.display_status, d.health_score, d.commissioned_on,
        m.last_maintained_at, d.manufacturer, d.serial_no
      FROM v_device_state v JOIN devices d ON d.id = v.device_id JOIN subsystems s ON s.id = v.subsystem_id
        LEFT JOIN v_device_maintenance m ON m.device_id = v.device_id
      """;

  @Select("<script>SELECT * FROM (" + ROW + """
      ) t WHERE true
      <if test="f.keyword != null and f.keyword.trim() != ''"><bind name="k" value="f.keyword.trim()"/>
        AND position(lower(#{k}) in lower(concat_ws(' ', asset_no, point_code, name, model))) > 0</if>
      <if test="f.category != null">AND category = #{f.category}</if>
      <if test="f.subsystemCode != null and f.subsystemCode != ''">AND subsystem_code = #{f.subsystemCode}</if>
      <if test="f.buildingId != null">AND building_id = #{f.buildingId}</if>
      <if test="f.floorId != null">AND floor_id = #{f.floorId}</if>
      <if test="f.displayStatus != null">AND display_status = #{f.displayStatus}</if>
      <if test="f.isKey != null">AND is_key = #{f.isKey}</if></script>""")
  IPage<DeviceRow> page(IPage<?> page, @Param("f") Filter filter);

  @Select(ROW + "WHERE v.device_id = #{id}")
  DeviceRow row(@Param("id") long id);

  record Stats(int total, int online, BigDecimal onlineRatePct, int offline, int unknown, int alarm, int repairing, int keyCount,
      int keyAbnormal) {}

  /** online 看连接，告警和维修中的设备也可能在线；其余按显示状态数，和列表筛选一致。 */
  /** 一台都没上报过时在线率为空。 */
  @Select("""
      SELECT count(*)::int AS total, count(*) FILTER (WHERE connection = 'ONLINE')::int AS online,
        CASE WHEN bool_or(connection <> 'UNKNOWN') THEN round(100.0 * count(*) FILTER (WHERE connection = 'ONLINE') / count(*), 1) END AS online_rate_pct,
        count(*) FILTER (WHERE display_status = 'OFFLINE')::int AS offline,
        count(*) FILTER (WHERE display_status = 'UNKNOWN')::int AS unknown,
        count(*) FILTER (WHERE display_status = 'ALARM')::int AS alarm,
        count(*) FILTER (WHERE display_status = 'REPAIRING')::int AS repairing,
        count(*) FILTER (WHERE is_key)::int AS key_count,
        count(*) FILTER (WHERE is_key AND device_id IN (SELECT device_id FROM v_point_abnormal))::int AS key_abnormal
      FROM v_device_state""")
  Stats stats();

  record CategoryStats(DeviceCategory category, int total, int offline, int unknown, int alarm, int repairing, int keyCount) {}

  @Select("""
      SELECT category, count(*)::int AS total, count(*) FILTER (WHERE display_status = 'OFFLINE')::int AS offline,
        count(*) FILTER (WHERE display_status = 'UNKNOWN')::int AS unknown,
        count(*) FILTER (WHERE display_status = 'ALARM')::int AS alarm,
        count(*) FILTER (WHERE display_status = 'REPAIRING')::int AS repairing, count(*) FILTER (WHERE is_key)::int AS key_count
      FROM v_device_state GROUP BY category ORDER BY total DESC, category""")
  List<CategoryStats> statsByCategory();

  record KeyDevice(Long id, String assetNo, String name, DeviceCategory category, String buildingName, String floorName,
      String roomName, DisplayStatus displayStatus, int abnormalCount, String healthNote, OffsetDateTime healthScoredAt) {}

  @Select("""
      SELECT v.device_id AS id, v.asset_no, v.name, v.category, v.building_name, v.floor_name, v.room_name, v.display_status,
        (SELECT count(*)::int FROM v_point_abnormal a WHERE a.device_id = v.device_id) AS abnormal_count, d.health_note, d.health_scored_at
      FROM v_device_state v JOIN devices d ON d.id = v.device_id WHERE v.is_key ORDER BY v.asset_no LIMIT 500""")
  List<KeyDevice> keyDevices();

  @Select("SELECT id FROM subsystems WHERE code = #{code} AND enabled")
  Long subsystemId(@Param("code") String code);

  @Select("SELECT rated_params::text FROM devices WHERE id = #{id}")
  String ratedParams(@Param("id") long id);

  @Update("UPDATE devices SET rated_params = #{json,jdbcType=VARCHAR}::jsonb WHERE id = #{id}")
  int setRatedParams(@Param("id") long id, @Param("json") String json);

  /** 只留最新的，晚到的旧结果不要。 */
  @Update("""
      UPDATE devices SET health_score = round(#{d.healthScore}, 1), health_note = #{d.conclusion,jdbcType=VARCHAR}, health_scored_at = #{d.diagnosedAt}
      WHERE id = #{d.deviceId} AND deleted_at IS NULL AND (health_scored_at IS NULL OR health_scored_at < #{d.diagnosedAt})""")
  int setHealth(@Param("d") DeviceDiagnosed d);

  @Select("SELECT * FROM devices WHERE id = #{id} AND deleted_at IS NULL FOR UPDATE")
  Device lock(@Param("id") long id);

  // ———— 位置记录 ————

  @Update("UPDATE device_locations SET valid_to = now(), updated_at = now() WHERE device_id = #{id} AND valid_to IS NULL")
  int closeLocation(@Param("id") long id);

  /** 给还没有当前位置的设备记一条。 */
  @Insert("""
      <script>INSERT INTO device_locations (device_id, building_id, floor_id, room_id, valid_from, moved_by)
      SELECT d.id, d.building_id, d.floor_id, d.room_id, now(), #{userId} FROM devices d WHERE d.id IN
      <foreach collection="ids" item="i" open="(" separator="," close=")">#{i}</foreach></script>""")
  int openLocations(@Param("ids") List<Long> ids, @Param("userId") long userId);

  // ———— 测点 ————

  record PointConfig(Long id, String code, String name, String unit, Long gatewayId, String sourceAddress, BigDecimal scale,
      Integer sampleSeconds, BigDecimal normalMin, BigDecimal normalMax) {}

  @Select("""
      SELECT point_id AS id, code, name, unit, gateway_id, source_address, scale, sample_seconds, normal_min, normal_max
      FROM v_device_point WHERE device_id = #{deviceId} ORDER BY point_id""")
  List<PointConfig> points(@Param("deviceId") long deviceId);

  @Select("SELECT count(*) FROM gateways WHERE id = #{id} AND deleted_at IS NULL")
  int gatewayExists(@Param("id") long id);

  @Update("""
      <script>UPDATE device_points SET deleted_at = now(), updated_at = now() WHERE device_id = #{deviceId} AND deleted_at IS NULL
      <if test="!keep.isEmpty()">AND id NOT IN
        <foreach collection="keep" item="i" open="(" separator="," close=")">#{i}</foreach></if></script>""")
  int deletePointsExcept(@Param("deviceId") long deviceId, @Param("keep") List<Long> keep);

  /** 先把代码和地址让出来，这样两个测点可以互换。 */
  @Update("UPDATE device_points SET code = '~' || id, source_address = NULL WHERE device_id = #{deviceId} AND deleted_at IS NULL")
  int releasePoints(@Param("deviceId") long deviceId);

  @Update("""
      UPDATE device_points SET code = #{p.code}, name = #{p.name}, unit = #{p.unit,jdbcType=VARCHAR},
        gateway_id = #{p.gatewayId,jdbcType=BIGINT}, source_address = #{p.sourceAddress,jdbcType=VARCHAR}, scale = #{p.scale},
        sample_seconds = #{p.sampleSeconds}, normal_min = #{p.normalMin,jdbcType=NUMERIC},
        normal_max = #{p.normalMax,jdbcType=NUMERIC}, updated_at = now()
      WHERE id = #{p.id} AND device_id = #{deviceId} AND deleted_at IS NULL""")
  int updatePoint(@Param("deviceId") long deviceId, @Param("p") PointConfig p);

  @Insert("""
      INSERT INTO device_points (device_id, code, name, unit, gateway_id, source_address, scale, sample_seconds, normal_min, normal_max)
      VALUES (#{deviceId}, #{p.code}, #{p.name}, #{p.unit,jdbcType=VARCHAR}, #{p.gatewayId,jdbcType=BIGINT},
        #{p.sourceAddress,jdbcType=VARCHAR}, #{p.scale}, #{p.sampleSeconds}, #{p.normalMin,jdbcType=NUMERIC}, #{p.normalMax,jdbcType=NUMERIC})""")
  int insertPoint(@Param("deviceId") long deviceId, @Param("p") PointConfig p);
}
