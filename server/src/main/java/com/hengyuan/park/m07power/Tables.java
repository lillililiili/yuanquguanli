package com.hengyuan.park.m07power;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.db.BaseEntity;
import com.hengyuan.park.m07power.PowerReadings.DayPeak;
import com.hengyuan.park.m07power.PowerTypes.Metric;
import com.hengyuan.park.m07power.PowerTypes.NodeType;
import com.hengyuan.park.m07power.PowerTypes.PlanStatus;
import com.hengyuan.park.m07power.PowerTypes.StorageMode;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M07 的表和查询。 */
final class Tables {
  private Tables() {}

  record NodeRow(Long id, String code, String name, NodeType type, Long deviceId, String voltageLevel,
      BigDecimal ratedCapacityKva, BigDecimal posX, BigDecimal posY) {}

  record LinkRow(Long fromNodeId, Long toNodeId) {}

  /** 某个元件的某个量，带最新一条读数。 */
  record MapRow(Long id, Long nodeId, NodeType type, Metric metric, Long pointId, BigDecimal lastValue, String lastText,
      DataQuality lastQuality, OffsetDateTime lastCollectedAt) {}

  record MinuteRow(OffsetDateTime time, BigDecimal loadKw, BigDecimal gridKw, BigDecimal pvKw, BigDecimal storageKw,
      DataQuality quality) {}

  record HourRow(OffsetDateTime hourStart, BigDecimal avgKva, BigDecimal maxKva, BigDecimal maxLoadRatePct,
      BigDecimal maxOilTempC) {}

  record QualityRow(OffsetDateTime measuredAt, BigDecimal voltageKv, BigDecimal frequencyHz, BigDecimal powerFactor,
      BigDecimal thduPct, BigDecimal unbalancePct, DataQuality quality) {}

  /** 计划时段里实测到的情况。measured 有读数的分钟数，matched 方向对得上的分钟数。 */
  record Evidence(Integer measured, Integer matched, BigDecimal energyKwh) {}

  @Mapper
  interface NodeMapper {
    @Select("SELECT * FROM power_nodes WHERE deleted_at IS NULL ORDER BY pos_y, pos_x, id")
    List<NodeRow> nodes();

    @Select("""
        SELECT l.from_node_id, l.to_node_id FROM power_links l
          JOIN power_nodes a ON a.id = l.from_node_id AND a.deleted_at IS NULL
          JOIN power_nodes b ON b.id = l.to_node_id AND b.deleted_at IS NULL
        WHERE l.deleted_at IS NULL ORDER BY l.id""")
    List<LinkRow> links();

    @Select("""
        SELECT m.id, m.node_id, n.type, m.metric, m.point_id, m.last_value, m.last_text, m.last_quality, m.last_collected_at
        FROM power_point_maps m JOIN power_nodes n ON n.id = m.node_id AND n.deleted_at IS NULL ORDER BY m.id""")
    List<MapRow> maps();

    /** 按报警规则正在超限的测点。 */
    @Select("SELECT point_id FROM v_point_alarm")
    List<Long> alarmPoints();

    @Update("""
        UPDATE power_point_maps SET last_value = #{value,jdbcType=NUMERIC}, last_text = #{text,jdbcType=VARCHAR},
          last_quality = #{quality}, last_collected_at = #{at}, updated_at = now()
        WHERE id = #{id} AND (last_collected_at IS NULL OR last_collected_at <= #{at})""")
    int setLatest(@Param("id") long id, @Param("value") BigDecimal value, @Param("text") String text,
        @Param("quality") DataQuality quality, @Param("at") OffsetDateTime at);
  }

  record DayRow(BigDecimal pvKwh, Integer pvMinutes, BigDecimal pvMaxKw, BigDecimal dischargeKwh, BigDecimal chargeKwh,
      Integer storageMinutes, OffsetDateTime dataAt) {}

  @Mapper
  interface RollupMapper {
    /** 一天的发电、充放电量，按每分钟功率折算。minutes 是有数的分钟数。 */
    @Select("""
        SELECT sum(pv_kw) / 60 AS pv_kwh, count(pv_kw)::int AS pv_minutes, max(pv_kw) AS pv_max_kw,
          sum(GREATEST(storage_kw, 0)) / 60 AS discharge_kwh, sum(GREATEST(-storage_kw, 0)) / 60 AS charge_kwh,
          count(storage_kw)::int AS storage_minutes, max(minute_at) AS data_at
        FROM power_minutely WHERE minute_at >= #{from} AND minute_at < #{to}""")
    DayRow day(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    @Select("""
        SELECT minute_at AS minute, load_kw FROM power_minutely
        WHERE minute_at >= #{from} AND minute_at < #{to} AND load_kw IS NOT NULL ORDER BY load_kw DESC, minute_at LIMIT 1""")
    LoadMeasured peak(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    /** 每天负荷最高的那一分钟。没有数的日子也占一行。 */
    @Select("""
        SELECT g::date AS date, m.load_kw AS max_kw, m.minute_at AS max_at
        FROM generate_series(#{from}::date, #{to}::date - 1, interval '1 day') g
          LEFT JOIN LATERAL (SELECT load_kw, minute_at FROM power_minutely
            WHERE minute_at >= g::timestamp AT TIME ZONE 'Asia/Shanghai'
              AND minute_at < (g::timestamp + interval '1 day') AT TIME ZONE 'Asia/Shanghai' AND load_kw IS NOT NULL
            ORDER BY load_kw DESC, minute_at LIMIT 1) m ON true
        ORDER BY 1""")
    List<DayPeak> dailyPeaks(@Param("from") LocalDate from, @Param("to") LocalDate to);

    /** 同一分钟的读数分几批到，合到一行里。 */
    @Insert("""
        INSERT INTO power_minutely (minute_at, quality, parts) VALUES (#{minute}, 'MISSING', #{parts}::jsonb)
        ON CONFLICT (minute_at) DO UPDATE SET parts = power_minutely.parts || excluded.parts""")
    int mergeMinute(@Param("minute") OffsetDateTime minute, @Param("parts") String parts);

    @Select("SELECT parts::text FROM power_minutely WHERE minute_at = #{minute}")
    String parts(@Param("minute") OffsetDateTime minute);

    @Update("""
        UPDATE power_minutely SET load_kw = #{load,jdbcType=NUMERIC}, grid_kw = #{grid,jdbcType=NUMERIC},
          pv_kw = #{pv,jdbcType=NUMERIC}, storage_kw = #{storage,jdbcType=NUMERIC}, soc_pct = #{soc,jdbcType=NUMERIC},
          quality = #{quality}, updated_at = now()
        WHERE minute_at = #{minute}""")
    int setMinute(@Param("minute") OffsetDateTime minute, @Param("load") BigDecimal load, @Param("grid") BigDecimal grid,
        @Param("pv") BigDecimal pv, @Param("storage") BigDecimal storage, @Param("soc") BigDecimal soc,
        @Param("quality") DataQuality quality);

    /** 容量用这个小时第一次算时的，以后改了容量，旧记录不变。 */
    @Insert("""
        INSERT INTO transformer_hourly AS t (node_id, hour_start, avg_kva, max_kva, capacity_kva_snapshot,
          max_load_rate_pct, max_oil_temp_c)
        SELECT #{node}, #{hour}, a.avg_kva, a.max_kva, n.rated_capacity_kva,
          LEAST(a.max_kva * 100 / NULLIF(n.rated_capacity_kva, 0), 9999), a.max_temp
        FROM power_nodes n, (
          SELECT avg((parts -> #{kva} ->> 'v')::numeric) AS avg_kva, max((parts -> #{kva} ->> 'v')::numeric) AS max_kva,
            max((parts -> #{temp} ->> 'v')::numeric) AS max_temp
          FROM power_minutely WHERE minute_at >= #{hour} AND minute_at < #{hour}::timestamptz + interval '1 hour') a
        WHERE n.id = #{node}
        ON CONFLICT (node_id, hour_start) DO UPDATE SET avg_kva = excluded.avg_kva, max_kva = excluded.max_kva,
          max_oil_temp_c = excluded.max_oil_temp_c, updated_at = now(),
          max_load_rate_pct = LEAST(excluded.max_kva * 100 / NULLIF(t.capacity_kva_snapshot, 0), 9999)""")
    int rollTransformer(@Param("node") long node, @Param("hour") OffsetDateTime hour, @Param("kva") String kva,
        @Param("temp") String temp);

    /** 10 分钟内的平均值。 */
    @Insert("""
        INSERT INTO power_quality_records (node_id, measured_at, voltage_kv, frequency_hz, power_factor, thdu_pct,
          unbalance_pct, quality)
        SELECT #{node}, #{at}, v, f, p, t, u,
          CASE WHEN v IS NULL OR f IS NULL OR p IS NULL OR t IS NULL OR u IS NULL THEN 'MISSING' ELSE 'GOOD' END
        FROM (SELECT avg((parts -> (#{node} || '.VOLTAGE_KV') ->> 'v')::numeric) AS v,
            avg((parts -> (#{node} || '.FREQUENCY_HZ') ->> 'v')::numeric) AS f,
            avg((parts -> (#{node} || '.POWER_FACTOR') ->> 'v')::numeric) AS p,
            avg((parts -> (#{node} || '.THDU_PCT') ->> 'v')::numeric) AS t,
            avg((parts -> (#{node} || '.UNBALANCE_PCT') ->> 'v')::numeric) AS u
          FROM power_minutely WHERE minute_at >= #{at} AND minute_at < #{at}::timestamptz + interval '10 minutes') x
        ON CONFLICT (node_id, measured_at) DO UPDATE SET voltage_kv = excluded.voltage_kv,
          frequency_hz = excluded.frequency_hz, power_factor = excluded.power_factor, thdu_pct = excluded.thdu_pct,
          unbalance_pct = excluded.unbalance_pct, quality = excluded.quality, updated_at = now()""")
    int rollQuality(@Param("node") long node, @Param("at") OffsetDateTime at);

    /** 每 5 分钟一点，取平均。中间没收到数的也占一行，值是空的，曲线在那里断开。 */
    @Select("""
        SELECT g AS time, round(avg(m.load_kw), 3) AS load_kw, round(avg(m.grid_kw), 3) AS grid_kw,
          round(avg(m.pv_kw), 3) AS pv_kw, round(avg(m.storage_kw), 3) AS storage_kw,
          CASE WHEN count(m.load_kw) = 0 THEN 'MISSING' WHEN bool_or(m.quality = 'SPIKE_FIXED') THEN 'SPIKE_FIXED'
            WHEN bool_or(m.quality = 'FILLED') THEN 'FILLED' ELSE 'GOOD' END AS quality
        FROM generate_series(#{from}::timestamptz, #{to}::timestamptz - interval '1 second', interval '5 minutes') g
          LEFT JOIN power_minutely m ON m.minute_at >= g AND m.minute_at < g + interval '5 minutes'
        GROUP BY g ORDER BY g""")
    List<MinuteRow> curve(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    @Select("""
        SELECT hour_start, avg_kva, max_kva, max_load_rate_pct, max_oil_temp_c FROM transformer_hourly
        WHERE node_id = #{node} AND hour_start >= #{from} AND hour_start < #{to} ORDER BY hour_start""")
    List<HourRow> hours(@Param("node") long node, @Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    @Select("""
        SELECT measured_at, voltage_kv, frequency_hz, power_factor, thdu_pct, unbalance_pct, quality
        FROM power_quality_records WHERE node_id = #{node} AND measured_at >= #{from} AND measured_at < #{to}
        ORDER BY measured_at""")
    List<QualityRow> quality(@Param("node") long node, @Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    @Select("SELECT max(load_kw) FROM power_minutely WHERE minute_at >= #{from} AND minute_at < #{to}")
    BigDecimal maxLoad(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    /** @param sign 1 放电，-1 充电 */
    @Select("""
        SELECT count(kw)::int AS measured, count(*) FILTER (WHERE kw * #{sign} >= 0.05)::int AS matched,
          COALESCE(sum(kw * #{sign}) FILTER (WHERE kw * #{sign} >= 0.05), 0) / 60 AS energy_kwh
        FROM (SELECT (parts -> (#{node} || '.POWER_KW') ->> 'v')::numeric AS kw FROM power_minutely
          WHERE minute_at >= #{from} AND minute_at < #{to}) x""")
    Evidence evidence(@Param("node") long node, @Param("sign") int sign, @Param("from") OffsetDateTime from,
        @Param("to") OffsetDateTime to);
  }

  @TableName("storage_plans")
  static class StoragePlan extends BaseEntity {
    public String planNo;
    public Long nodeId;
    public StorageMode mode;
    public BigDecimal powerKw;
    public OffsetDateTime startAt;
    public OffsetDateTime endAt;
    public BigDecimal minSocPct;
    public BigDecimal maxSocPct;
    public PlanStatus status;
    public Long createdBy;
    public Long confirmedBy;
    public OffsetDateTime confirmedAt;
    public String commandNo;
    public OffsetDateTime ackedAt;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) // 取消没成功时要能清掉
    public String cancelCommandNo;
    public String cancelReason;
    public BigDecimal actualEnergyKwh;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    public String failReason;
    public String idempotencyKey;
  }

  @Mapper
  interface PlanMapper extends BaseMapper<StoragePlan> {
    @Select("SELECT * FROM storage_plans WHERE id = #{id} FOR UPDATE")
    StoragePlan lock(@Param("id") long id);

    /** 编制计划一个一个来，编号才不会重，时段才查得准。 */
    @Select("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('storage_plans'))) x")
    Integer queue();

    @Select("SELECT COALESCE(max(right(plan_no, 3)::int), 0) + 1 FROM storage_plans WHERE plan_no LIKE #{prefix} || '%'")
    int nextNo(@Param("prefix") String prefix);

    @Select("""
        SELECT * FROM storage_plans WHERE node_id = #{node} AND status IN ('PENDING','SENT','RUNNING')
          AND start_at < #{to} AND end_at > #{from} ORDER BY start_at LIMIT 1""")
    StoragePlan overlap(@Param("node") long node, @Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    @Select("""
        SELECT id FROM storage_plans WHERE (status = 'PENDING' AND start_at <= #{now})
          OR (status IN ('SENT','RUNNING') AND start_at <= #{now}) ORDER BY id""")
    List<Long> due(@Param("now") OffsetDateTime now);
  }
}
