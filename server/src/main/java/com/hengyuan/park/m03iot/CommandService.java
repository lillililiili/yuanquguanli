package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.CommandFinished;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.db.AfterCommit;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m03iot.Codes.CommandStatus;
import com.hengyuan.park.m03iot.Codes.CommandType;
import com.hengyuan.park.m03iot.IotMapper.CommandRow;
import com.hengyuan.park.m03iot.IotMapper.Target;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 给设备下指令。存一条记录，提交后发给网关，等回执；等不到就算超时。 */
@Service
class CommandService implements DeviceControl {
  private static final Logger log = LoggerFactory.getLogger(CommandService.class);
  /** 从发出算起，多久没回执算超时。消息过了这个时间网关也不会再收到。 */
  static final int TIMEOUT_SECONDS = 30;
  static final String STORAGE_PLAN = "STORAGE_PLAN";

  record CommandView(String commandNo, Long deviceId, String deviceName, String command, String commandText,
      Map<String, Object> params, String reason, CommandStatus status, String requestedByName, OffsetDateTime createdAt,
      OffsetDateTime sentAt, OffsetDateTime ackedAt, String failReason) {}

  /** 发给网关的内容。 */
  record Outgoing(String commandNo, String assetNo, String pointCode, String command, Map<String, Object> params,
      OffsetDateTime expiresAt) {}

  private final IotMapper mapper;
  private final DeviceStates states;
  private final ObjectProvider<MqttLink> mqtt;
  private final PushHub push;
  private final ApplicationEventPublisher events;
  private final JsonMapper json;

  CommandService(IotMapper mapper, DeviceStates states, ObjectProvider<MqttLink> mqtt, PushHub push,
      ApplicationEventPublisher events, JsonMapper json) {
    this.mapper = mapper;
    this.states = states;
    this.mqtt = mqtt;
    this.push = push;
    this.events = events;
    this.json = json;
  }

  @Override
  @Transactional
  public String send(Command c) {
    CommandRow old = mapper.commandByKey(c.idempotencyKey());
    if (old != null) return sameOrThrow(old, c);

    Target d = mapper.target(c.deviceId());
    if (d == null) throw new BizException(ErrorCode.NOT_FOUND, "没找到这台设备");
    CommandType type = CommandType.find(c.command());
    if (type == null) throw BizException.field("command", "没有这种指令");
    if (type.isPlan() != STORAGE_PLAN.equals(c.sourceType())) {
      throw new BizException(ErrorCode.WRONG_STATUS, "储能充放电要在供配电页提交计划，确认后下发");
    }
    if (d.subsystemCode().equals("POWER") && !type.isPlan()) {
      throw new BizException(ErrorCode.WRONG_STATUS, "供配电设备只能看，不能远程操作");
    }
    if (!type.categories.contains(d.category())) throw BizException.field("command", "这台设备不支持“" + type.text() + "”");
    if (!d.controllable()) throw new BizException(ErrorCode.WRONG_STATUS, "这台设备没有开通远程控制");
    if (c.reason() == null || c.reason().isBlank()) throw BizException.field("reason", "请填写原因");
    if (c.reason().length() > 200) throw BizException.field("reason", "原因最多 200 个字");
    String wrong = type.check(c.params());
    if (wrong != null) throw BizException.field("params", wrong);
    if (d.gatewayId() == null) throw new BizException(ErrorCode.WRONG_STATUS, "这台设备还没有接入网关");
    if (!d.gatewayOnline()) throw new BizException(ErrorCode.UPSTREAM_DOWN, "网关离线，指令发不出去");
    MqttLink link = mqtt.getIfAvailable();
    if (link == null || !link.connected()) throw new BizException(ErrorCode.UPSTREAM_DOWN, "设备消息服务没有响应，请稍后重试");

    CurrentUser user = Auth.userOrNull();
    String no = "CMD-" + LocalDate.now(JsonConfig.BEIJING).format(DateTimeFormatter.BASIC_ISO_DATE) + "-"
        + String.format("%06d", mapper.nextCommandNo());
    String params = c.params() == null || c.params().isEmpty() ? null : json.writeValueAsString(c.params());
    int n = mapper.insertCommand(no, d.id(), d.gatewayId(), type.name(), params, c.reason().strip(),
        user == null ? 0 : user.id(), user == null ? "系统" : user.realName(), c.sourceType(), c.sourceId(), c.idempotencyKey());
    if (n == 0) return sameOrThrow(mapper.commandByKey(c.idempotencyKey()), c); // 同时来了两次，另一次先存了
    Outgoing out = new Outgoing(no, d.assetNo(), d.pointCode(), type.name(), c.params() == null ? Map.of() : c.params(),
        OffsetDateTime.now().plusSeconds(TIMEOUT_SECONDS));
    AfterCommit.run(() -> link.publish(d.gatewayCode(), "commands", json.writeValueAsBytes(out), TIMEOUT_SECONDS,
        () -> sent(no), () -> finish(no, CommandStatus.FAILED, "没有发到网关", false)));
    return no;
  }

  private static String sameOrThrow(CommandRow old, Command c) {
    if (old.deviceId() == c.deviceId() && old.command().equals(c.command())) return old.commandNo();
    throw new BizException(ErrorCode.BAD_REQUEST, "内容改过了，请重新提交");
  }

  private void sent(String no) {
    if (mapper.markSent(no) > 0) pushView(no);
  }

  /** 网关的回执。只认发给它的指令，别的网关冒充的不算。 */
  void acked(long gatewayId, String no, boolean succeeded, String message) {
    CommandRow c = mapper.command(no);
    if (c == null || !Long.valueOf(gatewayId).equals(c.gatewayId())) {
      log.warn("收到对不上的回执：网关 {}，指令 {}", gatewayId, no);
      return;
    }
    String why = succeeded ? null : message == null || message.isBlank() ? "设备没有执行" : message.strip();
    if (why != null && why.length() > 200) why = why.substring(0, 200);
    if (!finish(no, succeeded ? CommandStatus.SUCCEEDED : CommandStatus.FAILED, why, true) && c.status() == CommandStatus.TIMEOUT) {
      log.warn("指令 {} 超时后才收到回执，结果是{}", no, succeeded ? "成功" : "失败");
    }
  }

  private boolean finish(String no, CommandStatus status, String reason, boolean acked) {
    if (mapper.finish(no, status, reason, acked) == 0) return false; // 已经有结果了
    CommandRow c = mapper.command(no);
    pushView(no);
    events.publishEvent(new CommandFinished(no, c.sourceType(), c.sourceId(), status == CommandStatus.SUCCEEDED, reason));
    return true;
  }

  /** 没发出去的算失败，发了没回的算超时。程序中途重启留下的也在这里收尾，不会再补发。 */
  void closeStale() {
    for (IotMapper.Stale s : mapper.staleCommands(TIMEOUT_SECONDS)) {
      if (s.status() == CommandStatus.PENDING) finish(s.commandNo(), CommandStatus.FAILED, "没有发到网关", false);
      else finish(s.commandNo(), CommandStatus.TIMEOUT, "设备没有回应", false);
    }
  }

  CommandView view(String no) {
    CommandRow c = mapper.command(no);
    if (c == null) throw BizException.notFound();
    return view(c);
  }

  List<CommandView> recent(long deviceId) {
    return mapper.recentCommands(deviceId, 10).stream().map(this::view).toList();
  }

  private CommandView view(CommandRow c) {
    Map<String, Object> params = c.params() == null ? null : json.readValue(c.params(), new TypeReference<>() {});
    CommandType type = CommandType.find(c.command());
    return new CommandView(c.commandNo(), c.deviceId(), c.deviceName(), c.command(),
        type == null ? "其他指令" : type.describe(params), params, c.reason(), c.status(), c.requestedByName(), c.createdAt(),
        c.sentAt(), c.ackedAt(), c.failReason());
  }

  private void pushView(String no) {
    CommandView v = view(no);
    push.publish("device", "command", no, v, u -> u.can(Permission.DEVICE_CONTROL));
  }

  @Override
  public void changeOpenAlarms(long deviceId, int delta) {
    states.changeCounts(deviceId, delta, 0);
  }

  @Override
  public void changeOpenRepairs(long deviceId, int delta) {
    states.changeCounts(deviceId, 0, delta);
  }
}
