package com.hengyuan.park.m06energy;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.db.BaseEntity;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import com.hengyuan.park.m06energy.EnergyTypes.Category;
import com.hengyuan.park.m06energy.EnergyTypes.Scope;
import com.hengyuan.park.m06energy.EnergyTypes.StrategyStatus;
import com.hengyuan.park.m07power.DataQuality;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M06 的表和查询。 */
final class Tables {
  private Tables() {}

  @TableName("energy_meters")
  static class Meter extends SoftDeleteEntity {
    public String meterNo;
    public String name;
    public Long deviceId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    public Long pointId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    public Long parentMeterId;
    public Scope scope;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    public Category category;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    public Long buildingId;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    public Long floorId;
    public BigDecimal ratio;
  }

  record PointRow(Long pointId, Long deviceId, String name, String deviceName, String assetNo) {}

  @Mapper
  interface MeterMapper extends BaseMapper<Meter> {
    @Select("SELECT * FROM energy_meters WHERE deleted_at IS NULL AND point_id IS NOT NULL")
    List<Meter> connected();

    @Select("""
        WITH RECURSIVE up(id, parent_meter_id) AS (
          SELECT id, parent_meter_id FROM energy_meters WHERE id = #{id}
          UNION SELECT m.id, m.parent_meter_id FROM energy_meters m JOIN up ON m.id = up.parent_meter_id)
        SELECT id FROM up""")
    List<Long> selfAndAncestors(@Param("id") long id);

    /** 只列累计电量的测点，已经被别的电表用了的不列。 */
    @Select("""
        SELECT p.point_id, p.device_id, p.name, p.device_name, p.asset_no FROM v_device_point p
        WHERE p.unit = 'kWh' AND position(lower(#{keyword}) in lower(p.device_name || ' ' || p.asset_no || ' ' || p.name)) > 0
          AND NOT EXISTS (SELECT 1 FROM energy_meters m WHERE m.point_id = p.point_id AND m.deleted_at IS NULL
            AND m.id <> #{exceptId})
        ORDER BY p.asset_no, p.name LIMIT 50""")
    List<PointRow> points(@Param("keyword") String keyword, @Param("exceptId") long exceptId);

    @Select("SELECT point_id, device_id, name, device_name, asset_no FROM v_device_point WHERE point_id = #{id}")
    PointRow point(@Param("id") long id);
  }

  record HourRow(OffsetDateTime hourStart, Category category, BigDecimal energyKwh, DataQuality quality) {}

  record CategoryRow(Category category, BigDecimal energyKwh) {}

  record BuildingRow(Long buildingId, String buildingName, BigDecimal energyKwh, Boolean metered) {}

  record FloorRow(Long floorId, String floorName, BigDecimal energyKwh, Boolean metered) {}

  record FlowRow(String buildingName, Category category, BigDecimal energyKwh) {}

  record CarbonRow(LocalDate date, BigDecimal carbonKg) {}

  record ParkDay(BigDecimal energyKwh, BigDecimal carbonKg, BigDecimal carbonFactor, Boolean whole) {}

  record SlotRow(Long meterId, Scope scope, Long buildingId, Long floorId, OffsetDateTime slotStart, BigDecimal kw,
      BigDecimal dayKwh) {}

  record Covered(BigDecimal energyKwh, Integer hours) {}

  @Mapper
  interface UsageMapper {
    @Insert("""
        INSERT INTO energy_slots AS s (meter_id, slot_start, end_reading, end_at)
        SELECT m, slot, v, t FROM jsonb_to_recordset(#{rows}::jsonb) AS x(m bigint, slot timestamptz, v numeric, t timestamptz)
        ORDER BY m, slot
        ON CONFLICT (meter_id, slot_start) DO UPDATE SET end_reading = excluded.end_reading, end_at = excluded.end_at,
          updated_at = now() WHERE excluded.end_at >= s.end_at""")
    int mergeSlots(@Param("rows") String rows);

    @Delete("DELETE FROM energy_slots WHERE slot_start < #{before}")
    int deleteSlots(@Param("before") OffsetDateTime before);

    /**
     * 每块楼栋表、楼层表每 5 分钟的平均负荷，和当天到那时用了多少电。
     * 前 5 分钟没读数、读数变小（换过表）时是空的。装了表但一条读数都没有的，留一行空的。
     */
    @Select("""
        WITH s AS (
          SELECT meter_id, slot_start, end_reading, end_at,
            lag(slot_start) OVER w AS p_slot, lag(end_reading) OVER w AS p_reading, lag(end_at) OVER w AS p_at,
            (slot_start AT TIME ZONE 'Asia/Shanghai')::date::timestamp AT TIME ZONE 'Asia/Shanghai' AS day0
          FROM energy_slots WHERE slot_start >= #{from}::timestamptz - interval '5 minutes' AND slot_start < #{to}
          WINDOW w AS (PARTITION BY meter_id ORDER BY slot_start)),
        base AS (
          SELECT d.meter_id, d.day0, COALESCE(
            (SELECT end_reading FROM energy_hourly h WHERE h.meter_id = d.meter_id AND h.hour_start = d.day0 - interval '1 hour'),
            (SELECT start_reading FROM energy_hourly h WHERE h.meter_id = d.meter_id AND h.hour_start >= d.day0
              AND h.hour_start < d.day0 + interval '1 day' ORDER BY h.hour_start LIMIT 1)) AS reading
          FROM (SELECT DISTINCT meter_id, day0 FROM s) d)
        SELECT m.id AS meter_id, m.scope, m.building_id, m.floor_id, s.slot_start,
          CASE WHEN s.p_slot = s.slot_start - interval '5 minutes' AND s.end_reading >= s.p_reading
            THEN (s.end_reading - s.p_reading) * m.ratio * 3600 / extract(epoch FROM s.end_at - s.p_at) END AS kw,
          CASE WHEN s.end_reading >= b.reading THEN (s.end_reading - b.reading) * m.ratio END AS day_kwh
        FROM energy_meters m LEFT JOIN s ON s.meter_id = m.id AND s.slot_start >= #{from}
          LEFT JOIN base b ON b.meter_id = m.id AND b.day0 = s.day0
        WHERE m.scope IN ('BUILDING','FLOOR') AND m.deleted_at IS NULL ORDER BY m.id, s.slot_start""")
    List<SlotRow> slots(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    /**
     * 一批读数按“电表 + 小时”归好，合到小时表。rows 是 JSON 数组。
     * 楼栋和分项只在第一次建这一行时抄下来，以后电表改了归属，旧记录不变。
     */
    @Insert("""
        INSERT INTO energy_hourly AS h (meter_id, hour_start, quality, category_snapshot, building_id_snapshot,
          building_name_snapshot, start_reading, start_at, end_reading, end_at)
        SELECT m, hour, 'MISSING', category, building_id, building_name, v0, t0, v1, t1
        FROM jsonb_to_recordset(#{rows}::jsonb) AS x(m bigint, hour timestamptz, category varchar, building_id bigint,
          building_name varchar, v0 numeric, t0 timestamptz, v1 numeric, t1 timestamptz)
        ORDER BY m, hour
        ON CONFLICT (meter_id, hour_start) DO UPDATE SET updated_at = now(),
          start_reading = CASE WHEN excluded.start_at < h.start_at THEN excluded.start_reading ELSE h.start_reading END,
          start_at = LEAST(h.start_at, excluded.start_at),
          end_reading = CASE WHEN excluded.end_at >= h.end_at THEN excluded.end_reading ELSE h.end_reading END,
          end_at = GREATEST(h.end_at, excluded.end_at)""")
    int mergeHours(@Param("rows") String rows);

    /**
     * 重算这些小时和它们后面一小时的用电量。上一小时有读数就从它的末尾算起；没有就从本小时第一条算起，
     * 那样会漏掉前面一段，标缺测。读数变小说明换过表，也从本小时第一条算起。
     */
    @Update("""
        UPDATE energy_hourly h SET updated_at = now(), energy_kwh = c.kwh,
          quality = CASE WHEN c.kwh IS NULL OR NOT c.whole THEN 'MISSING' ELSE 'GOOD' END
        FROM (
          SELECT h.id, NULLIF(GREATEST((h.end_reading - CASE WHEN p.end_reading <= h.end_reading THEN p.end_reading
              ELSE h.start_reading END) * m.ratio, -1), -1) AS kwh,
            COALESCE(p.end_reading <= h.end_reading, false) OR h.start_at < h.hour_start + interval '5 minutes' AS whole
          FROM energy_hourly h JOIN energy_meters m ON m.id = h.meter_id
            LEFT JOIN energy_hourly p ON p.meter_id = h.meter_id AND p.hour_start = h.hour_start - interval '1 hour'
          WHERE (h.meter_id, h.hour_start) IN (
            SELECT m, hour + a * interval '1 hour' FROM jsonb_to_recordset(#{rows}::jsonb) AS x(m bigint, hour timestamptz),
              generate_series(0, 1) a)) c
        WHERE h.id = c.id""")
    int countHours(@Param("rows") String rows);

    /**
     * 重算这些天和后一天。用当天末尾读数减前一天末尾读数，中间断过几小时也不会少算。
     * 前一天末尾没读数（断了超过 1 小时）就从当天第一条算起，标缺测；换过表的按小时加起来。
     * 碳排放因子：过去的日子用当时抄下来的，今天的用现在有效的。
     */
    @Insert("""
        INSERT INTO energy_daily AS d (meter_id, stat_date, energy_kwh, quality, category_snapshot, building_id_snapshot,
          building_name_snapshot, carbon_factor_snapshot, carbon_kg)
        SELECT c.meter_id, c.day, c.kwh, CASE WHEN c.kwh IS NULL OR NOT c.whole THEN 'MISSING' ELSE 'GOOD' END,
          c.category_snapshot, c.building_id_snapshot, c.building_name_snapshot, f.factor, c.kwh * f.factor
        FROM (
          SELECT k.meter_id, k.day, l.category_snapshot, l.building_id_snapshot, l.building_name_snapshot,
            CASE WHEN l.end_reading < COALESCE(p.end_reading, a.start_reading) THEN s.kwh
              ELSE (l.end_reading - COALESCE(p.end_reading, a.start_reading)) * m.ratio END AS kwh,
            p.end_reading IS NOT NULL OR a.start_at < k.t0 + interval '5 minutes' AS whole
          FROM (SELECT DISTINCT m AS meter_id, day + a AS day, (day + a)::timestamp AT TIME ZONE 'Asia/Shanghai' AS t0
              FROM (SELECT m, (hour AT TIME ZONE 'Asia/Shanghai')::date AS day
                FROM jsonb_to_recordset(#{rows}::jsonb) AS x(m bigint, hour timestamptz)) x, generate_series(0, 1) a) k
            JOIN energy_meters m ON m.id = k.meter_id
            JOIN LATERAL (SELECT * FROM energy_hourly h WHERE h.meter_id = k.meter_id AND h.hour_start >= k.t0
              AND h.hour_start < k.t0 + interval '1 day' ORDER BY h.hour_start DESC LIMIT 1) l ON true
            JOIN LATERAL (SELECT start_reading, start_at FROM energy_hourly h WHERE h.meter_id = k.meter_id
              AND h.hour_start >= k.t0 ORDER BY h.hour_start LIMIT 1) a ON true
            LEFT JOIN energy_hourly p ON p.meter_id = k.meter_id AND p.hour_start = k.t0 - interval '1 hour'
            LEFT JOIN LATERAL (SELECT sum(energy_kwh) AS kwh FROM energy_hourly h WHERE h.meter_id = k.meter_id
              AND h.hour_start >= k.t0 AND h.hour_start < k.t0 + interval '1 day') s ON true) c
          LEFT JOIN LATERAL (SELECT factor FROM carbon_factors WHERE energy_type = 'ELECTRICITY' AND valid_from <= c.day
            ORDER BY valid_from DESC LIMIT 1) f ON true
        ORDER BY c.meter_id, c.day
        ON CONFLICT (meter_id, stat_date) DO UPDATE SET energy_kwh = excluded.energy_kwh, quality = excluded.quality,
          updated_at = now(),
          carbon_factor_snapshot = CASE WHEN d.stat_date < (now() AT TIME ZONE 'Asia/Shanghai')::date
            THEN COALESCE(d.carbon_factor_snapshot, excluded.carbon_factor_snapshot) ELSE excluded.carbon_factor_snapshot END,
          carbon_kg = excluded.energy_kwh * CASE WHEN d.stat_date < (now() AT TIME ZONE 'Asia/Shanghai')::date
            THEN COALESCE(d.carbon_factor_snapshot, excluded.carbon_factor_snapshot) ELSE excluded.carbon_factor_snapshot END""")
    int countDays(@Param("rows") String rows);

    /** 园区总表这一天的合计。whole=false 表示有一段没测到。 */
    @Select("""
        SELECT sum(d.energy_kwh) AS energy_kwh, sum(d.carbon_kg) AS carbon_kg, max(d.carbon_factor_snapshot) AS carbon_factor,
          COALESCE(bool_and(d.quality <> 'MISSING'), false) AS whole
        FROM energy_daily d JOIN energy_meters m ON m.id = d.meter_id AND m.scope = 'PARK' WHERE d.stat_date = #{date}""")
    ParkDay parkDay(@Param("date") LocalDate date);

    @Select("""
        SELECT max(h.end_at) FROM energy_hourly h JOIN energy_meters m ON m.id = h.meter_id AND m.scope = 'PARK'
        WHERE h.hour_start >= #{from} AND h.hour_start < #{to}""")
    OffsetDateTime parkDataAt(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    /** 从 from 到 to 的园区用电，最后不满一小时的按比例折算。hours 是有数的小时数，用来判断缺没缺。 */
    @Select("""
        SELECT sum(energy_kwh * LEAST(1, extract(epoch FROM #{to}::timestamptz - hour_start) / 3600)) AS energy_kwh,
          count(DISTINCT hour_start) FILTER (WHERE energy_kwh IS NOT NULL)::int AS hours
        FROM energy_hourly h JOIN energy_meters m ON m.id = h.meter_id AND m.scope = 'PARK'
        WHERE hour_start >= #{from} AND hour_start < #{to}""")
    Covered parkUntil(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);

    @Select("""
        SELECT d.category_snapshot AS category, sum(d.energy_kwh) AS energy_kwh
        FROM energy_daily d JOIN energy_meters m ON m.id = d.meter_id AND m.scope = 'CATEGORY'
        WHERE d.stat_date >= #{from} AND d.stat_date < #{to} AND d.category_snapshot IS NOT NULL GROUP BY 1""")
    List<CategoryRow> byCategory(@Param("from") LocalDate from, @Param("to") LocalDate to);

    @Select("""
        SELECT h.hour_start, h.category_snapshot AS category, sum(h.energy_kwh) AS energy_kwh,
          CASE WHEN bool_or(h.quality = 'MISSING') THEN 'MISSING' ELSE 'GOOD' END AS quality
        FROM energy_hourly h JOIN energy_meters m ON m.id = h.meter_id AND m.scope = 'CATEGORY'
        WHERE h.hour_start >= #{from} AND h.hour_start < #{to}
          AND h.category_snapshot = COALESCE(#{category,jdbcType=VARCHAR}, h.category_snapshot)
        GROUP BY 1, 2 ORDER BY 1, 2""")
    List<HourRow> hours(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to,
        @Param("category") Category category);

    /** 楼栋有楼栋表就用它，没有就把楼层表加起来。 */
    @Select("""
        WITH d AS (SELECT y.building_id_snapshot AS id, m.scope, sum(y.energy_kwh) AS kwh
          FROM energy_daily y JOIN energy_meters m ON m.id = y.meter_id
          WHERE y.stat_date = #{date} AND m.scope IN ('BUILDING','FLOOR') GROUP BY 1, 2)
        SELECT b.building_id, b.building_name, COALESCE(x.kwh, f.kwh) AS energy_kwh,
          x.id IS NOT NULL OR f.id IS NOT NULL OR EXISTS (SELECT 1 FROM energy_meters m WHERE m.building_id = b.building_id
            AND m.scope IN ('BUILDING','FLOOR') AND m.deleted_at IS NULL) AS metered
        FROM (SELECT DISTINCT building_id, building_name FROM v_device_state WHERE building_id IS NOT NULL) b
          LEFT JOIN d x ON x.id = b.building_id AND x.scope = 'BUILDING'
          LEFT JOIN d f ON f.id = b.building_id AND f.scope = 'FLOOR'
        ORDER BY b.building_id""")
    List<BuildingRow> byBuilding(@Param("date") LocalDate date);

    @Select("""
        SELECT f.floor_id, f.floor_name, sum(y.energy_kwh) AS energy_kwh, count(m.id) > 0 AS metered
        FROM (SELECT DISTINCT floor_id, floor_name FROM v_device_state WHERE building_id = #{building} AND floor_id IS NOT NULL) f
          LEFT JOIN energy_meters m ON m.floor_id = f.floor_id AND m.scope = 'FLOOR' AND m.deleted_at IS NULL
          LEFT JOIN energy_daily y ON y.meter_id = m.id AND y.stat_date = #{date}
        GROUP BY 1, 2 ORDER BY 1 DESC""")
    List<FloorRow> byFloor(@Param("building") long building, @Param("date") LocalDate date);

    @Select("""
        SELECT d.building_name_snapshot AS building_name, d.category_snapshot AS category, sum(d.energy_kwh) AS energy_kwh
        FROM energy_daily d JOIN energy_meters m ON m.id = d.meter_id AND m.scope = 'CATEGORY'
        WHERE d.stat_date = #{date} AND d.building_id_snapshot IS NOT NULL AND d.energy_kwh > 0
        GROUP BY 1, 2, d.building_id_snapshot ORDER BY d.building_id_snapshot, 2""")
    List<FlowRow> flow(@Param("date") LocalDate date);

    /** 没有数的日子也占一行。 */
    @Select("""
        SELECT g::date AS date, sum(d.carbon_kg) AS carbon_kg
        FROM generate_series(#{from}::date, #{to}::date - 1, interval '1 day') g
          LEFT JOIN energy_daily d ON d.stat_date = g::date AND d.meter_id IN (SELECT id FROM energy_meters WHERE scope = 'PARK')
        GROUP BY 1 ORDER BY 1""")
    List<CarbonRow> carbon(@Param("from") LocalDate from, @Param("to") LocalDate to);
  }

  @TableName("load_limits")
  static class LoadLimit extends BaseEntity {
    public BigDecimal limitKw;
    public OffsetDateTime validFrom;
    public Long setBy;
    public OffsetDateTime voidedAt;
    public Long voidedBy;
  }

  @TableName("carbon_factors")
  static class CarbonFactor extends BaseEntity {
    public String energyType;
    public BigDecimal factor;
    public LocalDate validFrom;
    public String source;
  }

  @TableName("carbon_targets")
  static class CarbonTarget extends BaseEntity {
    public String period;
    public BigDecimal targetT;
    public Long setBy;
  }

  @TableName("load_alarms")
  static class LoadAlarm extends BaseEntity {
    public String signalNo;
    public BigDecimal limitKwSnapshot;
    public BigDecimal peakKw;
    public OffsetDateTime startedAt;
    public OffsetDateTime recoveredAt;
  }

  @Mapper
  interface LimitMapper extends BaseMapper<LoadLimit> {
    @Select("SELECT limit_kw FROM load_limits WHERE valid_from <= #{at} AND (voided_at IS NULL OR voided_at > #{at}) "
        + "ORDER BY valid_from DESC LIMIT 1")
    BigDecimal at(@Param("at") OffsetDateTime at);

    /** started 那时用的上限，到 now 是不是已经作废了。 */
    @Select("SELECT COALESCE((SELECT voided_at <= #{now} FROM load_limits WHERE valid_from <= #{started} "
        + "AND (voided_at IS NULL OR voided_at > #{started}) ORDER BY valid_from DESC LIMIT 1), false)")
    boolean voidedSince(@Param("started") OffsetDateTime started, @Param("now") OffsetDateTime now);

    /** 两个人同时作废时排队，免得最后一条也没了。 */
    @Select("SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('load_limits'))) x")
    int queue();
  }

  @Mapper
  interface FactorMapper extends BaseMapper<CarbonFactor> {}

  @Mapper
  interface TargetMapper extends BaseMapper<CarbonTarget> {}

  @Mapper
  interface AlarmMapper extends BaseMapper<LoadAlarm> {
    @Select("SELECT * FROM load_alarms WHERE recovered_at IS NULL FOR UPDATE")
    LoadAlarm open();
  }

  record ForecastRow(OffsetDateTime time, BigDecimal forecastKw, OffsetDateTime generatedAt, String modelName) {}

  @Mapper
  interface ForecastMapper {
    /** 这一天最近算出来的一批预测。 */
    @Select("""
        SELECT target_time AS time, forecast_kw, generated_at, model_name_snapshot AS model_name FROM load_forecasts
        WHERE target_time >= #{from} AND target_time < #{to} AND batch_no = (
          SELECT batch_no FROM load_forecasts WHERE target_time >= #{from} AND target_time < #{to}
          ORDER BY generated_at DESC, id DESC LIMIT 1)
        ORDER BY target_time""")
    List<ForecastRow> latest(@Param("from") OffsetDateTime from, @Param("to") OffsetDateTime to);
  }

  @TableName("peak_strategies")
  static class Strategy extends BaseEntity {
    public String title;
    public OffsetDateTime startAt;
    public OffsetDateTime endAt;
    public BigDecimal forecastPeakKwSnapshot;
    public BigDecimal limitKwSnapshot;
    public BigDecimal expectedCutKw;
    public BigDecimal actualCutKw;
    public StrategyStatus status;
    public Long adoptedBy;
    public OffsetDateTime adoptedAt;
    public String actions;
  }

  @Mapper
  interface StrategyMapper extends BaseMapper<Strategy> {
    @Select("SELECT * FROM peak_strategies WHERE id = #{id} FOR UPDATE")
    Strategy lock(@Param("id") long id);

    @Select("""
        SELECT id FROM peak_strategies WHERE (status = 'ADOPTED' AND start_at <= #{now})
          OR (status IN ('SUGGESTED','RUNNING') AND end_at <= #{now}) ORDER BY id""")
    List<Long> due(@Param("now") OffsetDateTime now);
  }
}
