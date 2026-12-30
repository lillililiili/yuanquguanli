package com.hengyuan.park.m07power;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.contract.CommandFinished;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m07power.PowerTypes.NodeType;
import com.hengyuan.park.m07power.PowerTypes.PlanStatus;
import com.hengyuan.park.m07power.PowerTypes.StorageMode;
import com.hengyuan.park.m07power.Tables.Evidence;
import com.hengyuan.park.m07power.Tables.NodeRow;
import com.hengyuan.park.m07power.Tables.PlanMapper;
import com.hengyuan.park.m07power.Tables.RollupMapper;
import com.hengyuan.park.m07power.Tables.StoragePlan;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 充放电计划。人确认后才下发；有没有执行看储能系统的回执和实测功率，不是到点就算完成。
 * 待下发 → 已下发 → 执行中 → 已完成；没执行或被拒绝是执行失败。
 */
@Service
class StoragePlanService {
  static final String SOURCE = "STORAGE_PLAN";
  private static final Logger log = LoggerFactory.getLogger(StoragePlanService.class);
  private static final Map<String, String> SORTABLE = Map.of("startAt", "start_at", "createdAt", "created_at");
  private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyyMMdd");
  private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");
  /** 结束后等一会儿再下结论，最后几分钟的读数可能还在路上。 */
  private static final Duration SETTLE = Duration.ofMinutes(3);

  private final PlanMapper plans;
  private final RollupMapper rollup;
  private final PowerService power;
  private final DeviceControl devices;
  private final UserDirectory users;
  private final PushHub push;
  private final TransactionTemplate tx;

  StoragePlanService(PlanMapper plans, RollupMapper rollup, PowerService power, DeviceControl devices,
      UserDirectory users, PushHub push, TransactionTemplate tx) {
    this.plans = plans;
    this.rollup = rollup;
    this.power = power;
    this.devices = devices;
    this.users = users;
    this.push = push;
    this.tx = tx;
  }

  record PlanView(Long id, String planNo, Long nodeId, StorageMode mode, BigDecimal powerKw, OffsetDateTime startAt,
      OffsetDateTime endAt, BigDecimal minSocPct, BigDecimal maxSocPct, PlanStatus status, boolean cancelling,
      String createdByName, String confirmedByName, OffsetDateTime confirmedAt, BigDecimal actualEnergyKwh,
      String cancelReason, String failReason, OffsetDateTime createdAt) {}

  record CreateRequest(@NotNull(message = "请选择储能") Long nodeId, @NotNull(message = "请选择充电或放电") StorageMode mode,
      @NotNull(message = "请填功率") @DecimalMin(value = "0", inclusive = false, message = "功率要大于 0")
      @Digits(integer = 9, fraction = 3, message = "最多 3 位小数") BigDecimal powerKw,
      @NotNull(message = "请填开始时间") OffsetDateTime startAt, @NotNull(message = "请填结束时间") OffsetDateTime endAt,
      @NotNull(message = "请填最低电量") @DecimalMin(value = "0", message = "0 到 100") @DecimalMax(value = "100", message = "0 到 100")
      @Digits(integer = 3, fraction = 2, message = "最多 2 位小数") BigDecimal minSocPct,
      @NotNull(message = "请填最高电量") @DecimalMin(value = "0", message = "0 到 100") @DecimalMax(value = "100", message = "0 到 100")
      @Digits(integer = 3, fraction = 2, message = "最多 2 位小数") BigDecimal maxSocPct) {}

  PageResult<PlanView> list(LocalDate date, PlanStatus status, PageQuery q) {
    Page<StoragePlan> page = q.toPage(SORTABLE, "startAt");
    var w = Wrappers.<StoragePlan>query().eq(status != null, "status", status);
    if (date != null) {
      OffsetDateTime from = date.atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
      w.lt("start_at", from.plusDays(1)).gt("end_at", from);
    }
    plans.selectPage(page, w);
    Map<Long, String> names = new HashMap<>();
    return PageResult.of(page, p -> view(p, names));
  }

  private PlanView view(StoragePlan p, Map<Long, String> names) {
    return new PlanView(p.id, p.planNo, p.nodeId, p.mode, p.powerKw, p.startAt, p.endAt, p.minSocPct, p.maxSocPct,
        p.status,
        p.cancelCommandNo != null && (p.status == PlanStatus.SENT || p.status == PlanStatus.RUNNING), name(p.createdBy, names),
        name(p.confirmedBy, names), p.confirmedAt, p.actualEnergyKwh, p.cancelReason, p.failReason, p.createdAt);
  }

  private String name(Long userId, Map<Long, String> names) {
    return userId == null ? null : names.computeIfAbsent(userId, id -> {
      UserBrief u = users.find(id);
      return u == null ? null : u.realName();
    });
  }

  @Transactional
  PlanView create(CreateRequest q, String key) {
    if (q.mode() == StorageMode.IDLE) throw BizException.field("mode", "请选择充电或放电");
    if (!q.endAt().isAfter(q.startAt())) throw BizException.field("endAt", "结束时间要晚于开始时间");
    if (Duration.between(q.startAt(), q.endAt()).compareTo(Duration.ofDays(1)) > 0) {
      throw BizException.field("endAt", "一个计划最长 24 小时");
    }
    if (!q.startAt().isAfter(OffsetDateTime.now())) throw BizException.field("startAt", "开始时间要晚于现在");
    if (q.maxSocPct().compareTo(q.minSocPct()) <= 0) throw BizException.field("maxSocPct", "最高电量要大于最低电量");
    NodeRow node = power.node(q.nodeId(), NodeType.STORAGE);
    String wrong = overRated(node, q.powerKw());
    if (wrong != null) throw BizException.field("powerKw", wrong);
    plans.queue();
    StoragePlan other = plans.overlap(q.nodeId(), q.startAt(), q.endAt());
    if (other != null) {
      throw BizException.field("startAt", "和 " + other.planNo + "（" + clock(other.startAt) + "–" + clock(other.endAt) + "）时间重叠");
    }
    String prefix = "SP-" + LocalDate.now(JsonConfig.BEIJING).format(DAY) + "-";
    StoragePlan p = new StoragePlan();
    p.planNo = prefix + "%03d".formatted(plans.nextNo(prefix));
    p.nodeId = q.nodeId();
    p.mode = q.mode();
    p.powerKw = q.powerKw();
    p.startAt = q.startAt();
    p.endAt = q.endAt();
    p.minSocPct = q.minSocPct();
    p.maxSocPct = q.maxSocPct();
    p.status = PlanStatus.PENDING;
    p.createdBy = Auth.user().id();
    p.idempotencyKey = key;
    plans.insert(p);
    LogTarget.set("充放电计划", p.planNo, null);
    return changed(p);
  }

  /** 没登记最大功率就不能编计划，不然填多大都会下发。 */
  private static String overRated(NodeRow storage, BigDecimal powerKw) {
    BigDecimal max = storage.ratedCapacityKva();
    if (max == null) return "这套储能还没登记最大功率，请找管理员在“基础资料”的接线图元件里填";
    return powerKw.compareTo(max) > 0 ? "不能超过最大功率 " + max.stripTrailingZeros().toPlainString() + " kW" : null;
  }

  @Transactional
  PlanView confirm(long id, String reason) {
    StoragePlan p = lock(id);
    if (p.status != PlanStatus.PENDING) throw new BizException(ErrorCode.WRONG_STATUS, "这个计划" + p.status.text() + "，不能再下发");
    if (!p.startAt.isAfter(OffsetDateTime.now())) {
      throw new BizException(ErrorCode.WRONG_STATUS, "开始时间已经过了，请重新建一个计划");
    }
    String wrong = overRated(power.node(p.nodeId, NodeType.STORAGE), p.powerKw);
    if (wrong != null) throw new BizException(ErrorCode.WRONG_STATUS, "计划功率 " + p.powerKw.stripTrailingZeros().toPlainString() + " kW，" + wrong);
    p.commandNo = send(p, "STORAGE_PLAN", Map.of("planNo", p.planNo, "mode", p.mode.name(), "powerKw", p.powerKw,
        "startAt", p.startAt.toString(), "endAt", p.endAt.toString(), "minSocPct", p.minSocPct, "maxSocPct", p.maxSocPct),
        blank(reason) ? "执行充放电计划 " + p.planNo : reason.strip());
    p.status = PlanStatus.SENT;
    p.confirmedBy = Auth.user().id();
    p.confirmedAt = OffsetDateTime.now();
    plans.updateById(p);
    return changed(p);
  }

  /** 没下发的直接取消；已经下发的要储能系统同意才算取消。 */
  @Transactional
  PlanView cancel(long id, String reason) {
    if (blank(reason)) throw BizException.field("reason", "请填取消原因");
    StoragePlan p = lock(id);
    if (p.cancelCommandNo != null) throw new BizException(ErrorCode.WRONG_STATUS, "正在取消，请等储能系统答复");
    switch (p.status) {
      case PENDING -> p.status = PlanStatus.CANCELLED;
      case SENT, RUNNING -> p.cancelCommandNo = send(p, "STORAGE_PLAN_CANCEL", Map.of("planNo", p.planNo), reason.strip());
      default -> throw new BizException(ErrorCode.WRONG_STATUS, "这个计划" + p.status.text() + "，不能取消");
    }
    p.cancelReason = reason.strip();
    p.failReason = null;
    plans.updateById(p);
    return changed(p);
  }

  private String send(StoragePlan p, String command, Map<String, Object> params, String reason) {
    NodeRow node = power.node(p.nodeId, NodeType.STORAGE);
    if (node.deviceId() == null) throw new BizException(ErrorCode.UPSTREAM_DOWN, "储能还没接入，不能下发");
    return devices.send(new DeviceControl.Command(node.deviceId(), command, params, reason, SOURCE, p.id,
        UUID.randomUUID().toString()));
  }

  private StoragePlan lock(long id) {
    StoragePlan p = plans.lock(id);
    if (p == null) throw BizException.notFound();
    LogTarget.set("充放电计划", p.planNo, null);
    return p;
  }

  private PlanView changed(StoragePlan p) {
    push.publish("power", "plan", String.valueOf(p.id), null, u -> true);
    return view(p, new HashMap<>());
  }

  /** 储能系统的回执。 */
  @EventListener
  void on(CommandFinished e) {
    if (!SOURCE.equals(e.sourceType()) || e.sourceId() == null) return;
    tx.executeWithoutResult(s -> {
      StoragePlan p = plans.lock(e.sourceId());
      if (p == null) return;
      String why = blank(e.failReason()) ? "储能系统没有说明原因" : cut(e.failReason());
      if (e.commandNo().equals(p.cancelCommandNo)) {
        if (p.status != PlanStatus.SENT && p.status != PlanStatus.RUNNING) return;
        if (e.succeeded()) {
          p.actualEnergyKwh = p.status == PlanStatus.RUNNING ? evidence(p, OffsetDateTime.now()).energyKwh() : null;
          p.status = PlanStatus.CANCELLED;
        } else {
          p.cancelCommandNo = null;
          p.failReason = cut("取消没成功：" + why);
        }
      } else if (e.commandNo().equals(p.commandNo) && p.status == PlanStatus.SENT) {
        if (e.succeeded()) {
          p.ackedAt = OffsetDateTime.now();
        } else {
          p.status = PlanStatus.FAILED;
          p.failReason = why;
        }
      } else {
        return;
      }
      plans.updateById(p);
      changed(p);
    });
  }

  @Scheduled(fixedDelay = 30_000, initialDelay = 30_000)
  void tick() {
    advance(OffsetDateTime.now());
  }

  /** 到时间的计划往下走一步。一条出错不影响别的。 */
  void advance(OffsetDateTime now) {
    for (Long id : plans.due(now)) {
      try {
        tx.executeWithoutResult(s -> advance(plans.lock(id), now));
      } catch (RuntimeException e) {
        log.error("充放电计划 {} 没推进成功", id, e);
      }
    }
  }

  private void advance(StoragePlan p, OffsetDateTime now) {
    PlanStatus before = p.status;
    boolean over = !now.isBefore(p.endAt.plus(SETTLE));
    if (p.status == PlanStatus.PENDING) {
      p.status = PlanStatus.CANCELLED;
      p.cancelReason = "到开始时间还没有下发";
    } else if (p.status == PlanStatus.SENT || p.status == PlanStatus.RUNNING) {
      Evidence e = evidence(p, now);
      if (p.status == PlanStatus.SENT && p.ackedAt != null && e.matched() > 0) p.status = PlanStatus.RUNNING;
      if (over && p.status == PlanStatus.RUNNING) {
        p.status = PlanStatus.FINISHED;
        p.actualEnergyKwh = e.energyKwh();
        p.failReason = null;
      } else if (over) {
        p.status = PlanStatus.FAILED;
        p.failReason = p.ackedAt == null ? "储能系统没有回执"
            : e.measured() == 0 ? "时段内没有收到储能读数，不知道有没有执行" : "时段内没有测到" + p.mode.text();
      }
    }
    if (p.status == before) return;
    plans.updateById(p);
    changed(p);
  }

  private Evidence evidence(StoragePlan p, OffsetDateTime now) {
    return rollup.evidence(p.nodeId, p.mode == StorageMode.DISCHARGE ? 1 : -1, p.startAt,
        now.isBefore(p.endAt) ? now : p.endAt);
  }

  private static String clock(OffsetDateTime t) {
    return t.atZoneSameInstant(JsonConfig.BEIJING).format(CLOCK);
  }

  private static boolean blank(String s) {
    return s == null || s.isBlank();
  }

  private static String cut(String s) {
    return s.length() > 200 ? s.substring(0, 200) : s;
  }
}
