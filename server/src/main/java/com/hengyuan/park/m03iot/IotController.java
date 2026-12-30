package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.contract.DeviceControl;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m03iot.Codes.DisplayStatus;
import com.hengyuan.park.m03iot.Codes.Quality;
import com.hengyuan.park.m03iot.CommandService.CommandView;
import com.hengyuan.park.m03iot.IotMapper.Bucket;
import com.hengyuan.park.m03iot.IotMapper.HourRow;
import com.hengyuan.park.m03iot.IotMapper.LatestPoint;
import com.hengyuan.park.m03iot.IotMapper.State;
import com.hengyuan.park.m03iot.IotMapper.SubsystemView;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

/** 实时读数、历史曲线、设备指令。 */
@RestController
@RequestMapping("/api/v1")
@RequirePermission(value = {Permission.OPS_VIEW, Permission.TWIN_VIEW}, any = true)
class IotController {
  private final IotMapper mapper;
  private final CommandService commands;

  IotController(IotMapper mapper, CommandService commands) {
    this.mapper = mapper;
    this.commands = commands;
  }

  record LatestView(DisplayStatus displayStatus, OffsetDateTime lastCollectedAt, List<LatestPoint> points) {}

  record HistoryView(String unit, List<Bucket> items) {}

  record CommandRequest(@NotBlank(message = "请选择指令") String command, Map<String, Object> params,
      @NotBlank(message = "请填写原因") @Size(max = 200, message = "原因最多 200 个字") String reason) {}

  @GetMapping("/devices/{id}/latest")
  ApiResponse<LatestView> latest(@PathVariable long id) {
    if (mapper.target(id) == null) throw BizException.notFound();
    State s = mapper.state(id);
    return ApiResponse.ok(new LatestView(s == null ? DisplayStatus.UNKNOWN : s.displayStatus(),
        s == null ? null : s.lastCollectedAt(), mapper.latest(id)));
  }

  @RequirePermission(Permission.DATA_EXPORT)
  @LogAction(module = "M03", value = "导出设备读数")
  @GetMapping("/devices/{id}/readings/export")
  void export(@PathVariable long id, HttpServletResponse res) throws IOException {
    if (!Auth.user().can(Permission.OPS_VIEW) && !Auth.user().can(Permission.TWIN_VIEW)) throw new BizException(ErrorCode.FORBIDDEN);
    IotMapper.Target d = mapper.target(id);
    if (d == null) throw BizException.notFound();
    LogTarget.set("设备", d.assetNo(), "最近 24 小时");
    List<HourRow> rows = mapper.dayHours(id);
    ExcelExporter.write(res, "设备读数 " + d.assetNo(), List.of(
        new Column<>("测点", 20, HourRow::name),
        new Column<>("时间", 22, HourRow::time),
        new Column<>("平均", 12, HourRow::avg),
        new Column<>("最低", 12, HourRow::min),
        new Column<>("最高", 12, HourRow::max),
        new Column<>("单位", 10, HourRow::unit),
        new Column<>("数据质量", 14, HourRow::quality)),
        p -> new PageResult<>(rows, rows.size(), 1, rows.size()));
  }

  /** 没数据的时段也返回一条，值是空的，曲线在那里断开。 */
  @GetMapping("/points/{id}/history")
  ApiResponse<HistoryView> history(@PathVariable long id,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime startAt,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime endAt,
      @RequestParam(defaultValue = "hour") String interval) {
    IotMapper.PointInfo p = mapper.point(id);
    if (p == null) throw BizException.notFound();
    boolean minute = interval.equals("minute");
    if (!minute && !interval.equals("hour")) throw BizException.field("interval", "只能按分钟或小时查");
    if (!endAt.isAfter(startAt)) throw BizException.field("endAt", "结束时间要晚于开始时间");
    Duration span = Duration.between(startAt, endAt);
    if (minute && span.compareTo(Duration.ofHours(25)) > 0) throw BizException.field("endAt", "按分钟最多查 24 小时");
    if (span.compareTo(Duration.ofDays(366)) > 0) throw BizException.field("endAt", "按小时最多查一年");

    int step = minute ? Math.max(60, p.sampleSeconds()) : 3600;
    OffsetDateTime from = startAt.truncatedTo(minute ? ChronoUnit.MINUTES : ChronoUnit.HOURS);
    List<Bucket> found = minute ? mapper.minutes(id, from, endAt, step) : mapper.hours(id, from, endAt);
    Map<Instant, Bucket> at = found.stream().collect(Collectors.toMap(b -> b.time().toInstant(), b -> b));
    List<Bucket> all = new ArrayList<>();
    OffsetDateTime now = OffsetDateTime.now();
    for (OffsetDateTime t = from; t.isBefore(endAt) && !t.isAfter(now); t = t.plusSeconds(step)) {
      Bucket b = at.get(t.toInstant());
      all.add(b != null ? b : new Bucket(t, null, null, null, Quality.MISSING));
    }
    return ApiResponse.ok(new HistoryView(p.unit(), all));
  }

  @RequirePermission(Permission.OPS_VIEW)
  @GetMapping("/subsystems")
  ApiResponse<List<SubsystemView>> subsystems() {
    return ApiResponse.ok(mapper.subsystems());
  }

  @RequirePermission(Permission.DEVICE_CONTROL)
  @Idempotent
  @LogAction(module = "M03", value = "下发指令")
  @PostMapping("/devices/{id}/commands")
  ApiResponse<CommandView> command(@PathVariable long id, @Valid @RequestBody CommandRequest q,
      @RequestHeader("Idempotency-Key") String key) {
    IotMapper.Target d = mapper.target(id);
    if (d != null) LogTarget.set("设备", d.assetNo(), q.reason());
    String no = commands.send(new DeviceControl.Command(id, q.command(), q.params(), q.reason(), null, null, key));
    return ApiResponse.ok(commands.view(no));
  }

  /** 这台设备最近 10 条指令。 */
  @RequirePermission(Permission.DEVICE_CONTROL)
  @GetMapping("/devices/{id}/commands")
  ApiResponse<List<CommandView>> recent(@PathVariable long id) {
    return ApiResponse.ok(commands.recent(id));
  }

  @RequirePermission(Permission.DEVICE_CONTROL)
  @GetMapping("/device-commands/{no}")
  ApiResponse<CommandView> commandResult(@PathVariable String no) {
    return ApiResponse.ok(commands.view(no));
  }
}
