package com.hengyuan.park.m04event;

import com.hengyuan.park.common.file.FileController.FileView;
import com.hengyuan.park.m04event.Enums.*;
import com.hengyuan.park.m04event.Tables.Event;
import com.hengyuan.park.m04event.Tables.Linkage;
import com.hengyuan.park.m04event.Tables.Timeline;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/** 事件接口的参数和返回，字段见 docs/02 第 3.2 节 M04。 */
final class Views {
  private Views() {}

  // ———— 返回 ————

  static class EventView {
    public final Long id;
    public final String eventNo;
    public final String title;
    public final Category category;
    public final Level level;
    public final Status status;
    public final Source source;
    public final String buildingName;
    public final String floorName;
    public final String roomName;
    public final String deviceName;
    public final BigDecimal triggerValue;
    public final BigDecimal threshold;
    public final String unit;
    public final OffsetDateTime occurredAt;
    public final String assigneeName;
    public final int signalCount;
    public final CloseType closeType;
    public final OffsetDateTime archivedAt;
    public final int version;

    EventView(Event e) {
      id = e.id;
      eventNo = e.eventNo;
      title = e.title;
      category = e.category;
      level = e.level;
      status = e.status;
      source = e.source;
      buildingName = e.buildingNameSnapshot;
      floorName = e.floorNameSnapshot;
      roomName = e.roomNameSnapshot;
      deviceName = e.deviceNameSnapshot;
      triggerValue = plain(e.triggerValueSnapshot);
      threshold = plain(e.thresholdSnapshot);
      unit = e.unitSnapshot;
      occurredAt = e.occurredAt;
      assigneeName = e.assigneeNameSnapshot;
      signalCount = e.signalCount;
      closeType = e.closeType;
      archivedAt = e.archivedAt;
      version = e.version;
    }

    /** 导出用，例：1号配电房 1F 变压器室 */
    String place() {
      return String.join(" ", java.util.stream.Stream.of(buildingName, floorName, roomName).filter(java.util.Objects::nonNull).toList());
    }
  }

  static final class EventDetail extends EventView {
    public final Long buildingId;
    public final Long floorId;
    public final Long deviceId;
    public final String assetNo;
    public final Long assigneeId;
    public final String assigneeDepartment;
    public final Long workOrderId;
    public final String workOrderNo;
    public final String handleResult;
    public final String reviewComment;
    public final int returnCount;
    public final String falseAlarmReason;
    public final AnalysisView analysis;
    public final List<TimelineView> timelines;
    public final List<LinkageView> linkages;
    public final List<FileView> files;
    public final List<SnapshotView> snapshots;
    public final List<Action> allowedActions;
    /** 现在还在告警。归档后会重新报一条，页面要先说清楚。 */
    public final boolean alarmActive;
    /** 触发告警的测点现在的读数，归档后不给。 */
    public final BigDecimal currentValue;
    public final List<SignalView> signals;
    /** 按系统设置，这个等级该通知谁。只在待通知时给。 */
    public final List<Long> defaultReceiverIds;
    /** 同一房间（没划房间就看楼层、楼栋）的设备。没有位置为 null。 */
    public final Impact impact;

    EventDetail(Event e, EventOrders.Brief order, AnalysisView analysis, List<TimelineView> timelines,
        List<LinkageView> linkages, List<FileView> files, List<SnapshotView> snapshots, List<Action> allowedActions,
        boolean alarmActive, BigDecimal currentValue, List<SignalView> signals, List<Long> defaultReceiverIds, Impact impact) {
      super(e);
      buildingId = e.buildingId;
      floorId = e.floorId;
      deviceId = e.deviceId;
      assetNo = e.assetNoSnapshot;
      assigneeId = e.assigneeId;
      assigneeDepartment = e.assigneeDeptSnapshot;
      workOrderId = order == null ? null : order.id();
      workOrderNo = order == null ? null : order.orderNo();
      handleResult = e.handleResult;
      reviewComment = e.reviewComment;
      returnCount = e.returnCount;
      falseAlarmReason = e.falseAlarmReason;
      this.analysis = analysis;
      this.timelines = timelines;
      this.linkages = linkages;
      this.files = files;
      this.snapshots = snapshots;
      this.allowedActions = allowedActions;
      this.alarmActive = alarmActive;
      this.currentValue = plain(currentValue);
      this.signals = signals;
      this.defaultReceiverIds = defaultReceiverIds;
      this.impact = impact;
    }
  }

  record SignalView(OffsetDateTime occurredAt, BigDecimal value, String unit, OffsetDateTime recoveredAt) {
    SignalView {
      value = plain(value);
    }
  }

  /** scopeText：同一房间、同一楼层、整栋楼。 */
  record Impact(String scopeText, int deviceCount, int alarmCount, int offlineCount) {}

  record Cause(@NotBlank(message = "请填原因") @Size(max = 200, message = "原因最多 200 个字") String text,
      @DecimalMin(value = "0", message = "占比在 0 到 100 之间") @DecimalMax(value = "100", message = "占比在 0 到 100 之间") BigDecimal weightPct) {}

  record AnalysisView(int version, Risk riskLevel, BigDecimal riskScore, String summary, List<Cause> causes,
      List<String> suggestions, AnalysisSource source, String modelName, OffsetDateTime confirmedAt) {}

  record TimelineView(String action, String content, String toStatusText, String operatorName, OffsetDateTime happenedAt) {
    static TimelineView of(Timeline t) {
      return new TimelineView(t.action, t.content, t.toStatus.text(), t.operatorNameSnapshot, t.happenedAt);
    }
  }

  record LinkageView(String action, String targetName, LinkageStatus status, OffsetDateTime executedAt, String failReason) {
    static LinkageView of(Linkage l) {
      return new LinkageView(l.action, l.targetName, l.status, l.executedAt, l.failReason);
    }
  }

  /** 识别抓拍图。box 是框的左、上、宽、高，占图的比例 0～1，没有为 null。 */
  record SnapshotView(Long id, String url, String cameraName, OffsetDateTime capturedAt, List<BigDecimal> box) {}

  record Counts(Map<Status, Integer> byStatus, int total) {}

  /** 可以通知、可以派单的人。canHandle 为真的才能派单，openCount 是手上没结束的工单。 */
  record Person(Long id, String realName, String departmentName, boolean canHandle, int openCount) {}

  // ———— 参数 ————

  /** 列表、统计、导出共用。日期时间包含开始，不包含结束。 */
  record EventFilter(String keyword, Status status, Scope scope, Category category, Level level, Long buildingId, Long deviceId,
      OffsetDateTime startAt, OffsetDateTime endAt, CloseType closeType) {
    EventFilter withoutStatus() {
      return new EventFilter(keyword, null, scope, category, level, buildingId, deviceId, startAt, endAt, closeType);
    }
  }

  enum Scope {
    OPEN, ARCHIVED
  }

  record CreateRequest(@NotBlank(message = "请填事件名称") @Size(max = 120, message = "名称最多 120 个字") String title,
      @NotNull(message = "请选类别") Category category, @NotNull(message = "请选等级") Level level, Long buildingId,
      Long floorId, Long roomId, Long deviceId, @Size(max = 60, message = "地点最多 60 个字") String outdoorPlace, OffsetDateTime occurredAt) {}

  record AnalysisRequest(@NotNull(message = "请选风险等级") Risk riskLevel,
      @NotBlank(message = "请填研判结论") @Size(max = 1000, message = "结论最多 1000 个字") String summary,
      @Size(max = 10, message = "原因最多 10 条") List<@Valid Cause> causes,
      @Size(max = 10, message = "建议最多 10 条") List<@NotBlank(message = "建议不能为空") @Size(max = 200, message = "每条建议最多 200 个字") String> suggestions,
      @Size(max = 80, message = "模型名称最多 80 个字") String modelName, @NotNull Integer version) {}

  record NotifyRequest(@NotEmpty(message = "请选通知谁") List<Long> receiverIds, List<Channel> channels,
      @NotNull Integer version) {}

  record DispatchRequest(@NotNull(message = "请选负责人") Long assigneeId,
      @Size(max = 1000, message = "要求最多 1000 个字") String content, @NotNull Integer version) {}

  record ReviewRequest(@NotNull(message = "请选通过或退回") Boolean passed,
      @Size(max = 500, message = "意见最多 500 个字") String comment, @NotNull Integer version) {}

  record ArchiveRequest(@NotNull Integer version) {}

  record FalseAlarmRequest(@NotBlank(message = "请填误报原因") @Size(max = 300, message = "原因最多 300 个字") String reason,
      @NotNull Integer version) {}

  /** 38.6000 显示成 38.6 */
  static BigDecimal plain(BigDecimal v) {
    if (v == null) return null;
    BigDecimal s = v.stripTrailingZeros();
    return s.scale() < 0 ? s.setScale(0) : s;
  }
}
