package com.hengyuan.park.m05work;

import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.annotation.Version;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.db.BaseEntity;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import com.hengyuan.park.m05work.Enums.*;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M05 的表和查询。 */
final class Tables {
  private Tables() {}

  @TableName("work_orders")
  static class Order extends BaseEntity {
    public String orderNo;
    public Type type;
    public String title;
    public String content;
    public Status status;
    public Long eventId;
    public String eventNoSnapshot;
    public Long planId;
    public LocalDate planDueOn;
    public Long deviceId;
    public String deviceNameSnapshot;
    public String assetNoSnapshot;
    public Long buildingId;
    public String locationSnapshot;
    public Long assigneeId;
    public String assigneeNameSnapshot;
    public String assigneeDeptSnapshot;
    public Long dispatchedBy;
    public OffsetDateTime acceptedAt;
    public OffsetDateTime arrivedAt;
    public OffsetDateTime submittedAt;
    public OffsetDateTime completedAt;
    public OffsetDateTime closedAt;
    public String closeReason;
    public String result;
    @Version public Integer version;
    public String idempotencyKey;

    /** 给人看的状态。事件工单交了结果、还没复核时说“待复核”，状态码和统计仍算处理中。 */
    String statusText() {
      return status == Status.PROCESSING && eventId != null && submittedAt != null ? "待复核" : status.text();
    }
  }

  @TableName("maintenance_plans")
  static class Plan extends SoftDeleteEntity {
    public String name;
    public Long deviceId;
    public String content;
    public Integer cycleDays;
    public LocalDate nextDueOn;
    public Long defaultAssigneeId;
    public Boolean enabled;
  }

  @Mapper
  interface MaintenancePlanMapper extends BaseMapper<Plan> {
    @Select("SELECT * FROM maintenance_plans WHERE id = #{id} AND deleted_at IS NULL FOR UPDATE")
    Plan lock(@Param("id") long id);

    @Select("SELECT id FROM maintenance_plans WHERE deleted_at IS NULL AND enabled AND next_due_on <= #{today} ORDER BY id")
    List<Long> due(@Param("today") LocalDate today);
  }

  @TableName("work_order_logs")
  static class OrderLog extends BaseEntity {
    public Long workOrderId;
    public String action;
    public String content;
    public Long operatorId;
    public String operatorNameSnapshot;
    public OffsetDateTime happenedAt;
    public String idempotencyKey;
  }

  @Mapper
  interface OrderMapper extends BaseMapper<Order> {
    record Load(Long assigneeId, Integer openCount, Integer doneToday) {}

    @Select("""
        SELECT assignee_id, count(*) FILTER (WHERE status IN ('PENDING_ACCEPT','PROCESSING'))::int AS open_count,
          count(*) FILTER (WHERE status = 'COMPLETED')::int AS done_today
        FROM work_orders WHERE status IN ('PENDING_ACCEPT','PROCESSING') OR completed_at >= #{today}
        GROUP BY assignee_id""")
    List<Load> loads(@Param("today") OffsetDateTime today);

    @Select("SELECT * FROM work_orders WHERE id = #{id} FOR UPDATE")
    Order lock(@Param("id") long id);

    /** 取编号排队，提交后自动放开。 */
    @Select("SELECT count(pg_advisory_xact_lock(5005))::int")
    int queue();

    @Select("SELECT coalesce(max(substr(order_no, length(#{prefix}) + 1)::int), 0) FROM work_orders WHERE order_no LIKE #{prefix} || '%'")
    int lastNo(@Param("prefix") String prefix);

    @Select("SELECT * FROM work_orders WHERE event_id = #{eventId} ORDER BY id DESC LIMIT 1")
    Order ofEvent(@Param("eventId") long eventId);

    @Select("""
        SELECT * FROM work_orders WHERE event_id = #{eventId} AND status IN ('PENDING_ACCEPT','PROCESSING') FOR UPDATE""")
    Order lockOpenOfEvent(@Param("eventId") long eventId);

    /** 退回后可以再次提交。 */
    @Update("UPDATE work_orders SET submitted_at = NULL, version = version + 1, updated_at = now() WHERE id = #{id}")
    int reopen(@Param("id") long id);
  }

  @Mapper
  interface LogMapper extends BaseMapper<OrderLog> {
    @Select("SELECT * FROM work_order_logs WHERE work_order_id = #{id} ORDER BY id")
    List<OrderLog> of(@Param("id") long id);

    @Select("SELECT work_order_id FROM work_order_logs WHERE idempotency_key = #{key}")
    Long orderOf(@Param("key") String key);
  }
}
