package com.hengyuan.park.m06energy;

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
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m06energy.EnergyTypes.ActionStatus;
import com.hengyuan.park.m06energy.EnergyTypes.StrategyStatus;
import com.hengyuan.park.m06energy.Tables.Strategy;
import com.hengyuan.park.m06energy.Tables.StrategyMapper;
import com.hengyuan.park.m07power.PowerReadings;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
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
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 削峰方案。方案由模型给（docs/01 的 Q06），这里管采纳、下发和结果。 */
@Service
class StrategyService {
  static final String SOURCE = "PEAK_STRATEGY";
  private static final Logger log = LoggerFactory.getLogger(StrategyService.class);
  private static final Map<String, String> SORTABLE = Map.of("startAt", "start_at");

  private final StrategyMapper mapper;
  private final DeviceControl devices;
  private final UserDirectory users;
  private final PowerReadings power;
  private final JsonMapper json;
  private final TransactionTemplate tx;

  StrategyService(StrategyMapper mapper, DeviceControl devices, UserDirectory users, PowerReadings power, JsonMapper json,
      TransactionTemplate tx) {
    this.mapper = mapper;
    this.devices = devices;
    this.users = users;
    this.power = power;
    this.json = json;
    this.tx = tx;
  }

  /**
   * 方案里的一步，存在 peak_strategies.actions 里。
   *
   * @param action 给人看的话，例“温度设定调到 24 ℃”
   * @param command 发给设备的指令和参数
   */
  record Action(long deviceId, String deviceName, String action, String command, Map<String, Object> params,
      BigDecimal cutKw, String commandNo, ActionStatus status, String failReason) {
    Action with(String no, ActionStatus next, String why) {
      return new Action(deviceId, deviceName, action, command, params, cutKw, no, next, why);
    }
  }

  record ActionView(Long deviceId, String deviceName, String action, BigDecimal cutKw, ActionStatus status, String failReason) {}

  record StrategyView(Long id, String title, List<ActionView> actions, OffsetDateTime startAt, OffsetDateTime endAt,
      BigDecimal forecastPeakKw, BigDecimal limitKw, BigDecimal expectedCutKw, BigDecimal actualCutKw,
      StrategyStatus status, String adoptedByName, OffsetDateTime adoptedAt) {}

  PageResult<StrategyView> list(LocalDate date, StrategyStatus status, PageQuery q) {
    Page<Strategy> page = q.toPage(SORTABLE, "-startAt");
    var w = Wrappers.<Strategy>query().eq(status != null, "status", status);
    if (date != null) w.lt("start_at", EnergyService.start(date.plusDays(1))).gt("end_at", EnergyService.start(date));
    mapper.selectPage(page, w);
    return PageResult.of(page, this::view);
  }

  private StrategyView view(Strategy s) {
    var who = s.adoptedBy == null ? null : users.find(s.adoptedBy);
    return new StrategyView(s.id, s.title, actions(s).stream()
        .map(a -> new ActionView(a.deviceId(), a.deviceName(), a.action(), a.cutKw(), a.status(), a.failReason())).toList(),
        s.startAt, s.endAt, s.forecastPeakKwSnapshot, s.limitKwSnapshot, s.expectedCutKw, s.actualCutKw, s.status,
        who == null ? null : who.realName(), s.adoptedAt);
  }

  private List<Action> actions(Strategy s) {
    return json.readValue(s.actions, new TypeReference<List<Action>>() {});
  }

  @Transactional
  StrategyView adopt(long id, String reason) {
    Strategy s = mapper.lock(id);
    if (s == null) throw BizException.notFound();
    LogTarget.set("削峰方案", s.title, null);
    if (s.status != StrategyStatus.SUGGESTED) {
      throw new BizException(ErrorCode.WRONG_STATUS, "这个方案" + s.status.text() + "，不能再采纳");
    }
    if (!s.endAt.isAfter(OffsetDateTime.now())) throw new BizException(ErrorCode.WRONG_STATUS, "方案的时间已经过了");
    String why = reason == null || reason.isBlank() ? "采纳削峰方案：" + s.title : reason.strip();
    // 有一台下不了，整个方案都不采纳；指令要等提交后才真的发出去
    s.actions = json.writeValueAsString(actions(s).stream().map(a -> a.with(devices.send(new DeviceControl.Command(
        a.deviceId(), a.command(), a.params(), why, SOURCE, s.id, UUID.randomUUID().toString())), ActionStatus.SENT, null)).toList());
    s.status = StrategyStatus.ADOPTED;
    s.adoptedBy = Auth.user().id();
    s.adoptedAt = OffsetDateTime.now();
    mapper.updateById(s);
    return view(s);
  }

  @EventListener
  void on(CommandFinished e) {
    if (!SOURCE.equals(e.sourceType()) || e.sourceId() == null) return;
    tx.executeWithoutResult(t -> {
      Strategy s = mapper.lock(e.sourceId());
      if (s == null) return;
      s.actions = json.writeValueAsString(actions(s).stream().map(a -> !e.commandNo().equals(a.commandNo()) ? a
          : a.with(a.commandNo(), e.succeeded() ? ActionStatus.SUCCEEDED : ActionStatus.FAILED,
              e.succeeded() ? null : e.failReason())).toList());
      mapper.updateById(s);
    });
  }

  @Scheduled(fixedDelay = 30_000, initialDelay = 30_000)
  void tick() {
    advance(OffsetDateTime.now());
  }

  void advance(OffsetDateTime now) {
    for (Long id : mapper.due(now)) {
      try {
        tx.executeWithoutResult(t -> advance(mapper.lock(id), now));
      } catch (RuntimeException e) {
        log.error("削峰方案 {} 没推进成功", id, e);
      }
    }
  }

  private void advance(Strategy s, OffsetDateTime now) {
    boolean over = !now.isBefore(s.endAt);
    switch (s.status) {
      case SUGGESTED -> {
        if (!over) return;
        s.status = StrategyStatus.EXPIRED;
      }
      case ADOPTED, RUNNING -> {
        if (!over && s.status == StrategyStatus.RUNNING) return;
        s.status = over ? StrategyStatus.FINISHED : StrategyStatus.RUNNING;
        if (over && s.forecastPeakKwSnapshot != null) {
          BigDecimal max = power.maxLoad(s.startAt, s.endAt);
          s.actualCutKw = max == null ? null : s.forecastPeakKwSnapshot.subtract(max);
        }
      }
      default -> {
        return;
      }
    }
    mapper.updateById(s);
  }
}
