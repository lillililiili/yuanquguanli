package com.hengyuan.park.m08security;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.PublicApi;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelExporter.Column;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m08security.Codes.DisplayStatus;
import com.hengyuan.park.m08security.Codes.ResultCode;
import com.hengyuan.park.m08security.Codes.ReviewResult;
import com.hengyuan.park.m08security.Codes.VideoStatus;
import com.hengyuan.park.m08security.Codes.ViewType;
import com.hengyuan.park.m08security.SecurityMapper.Filter;
import com.hengyuan.park.m08security.SecurityMapper.Summary;
import com.hengyuan.park.m08security.SecurityMapper.Zone;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
@RequirePermission(Permission.SECURITY_VIEW)
class SecurityController {
  private final SecurityService service;

  SecurityController(SecurityService service) {
    this.service = service;
  }

  record CameraView(Long id, Long deviceId, String name, String assetNo, String location, boolean ptz, DisplayStatus displayStatus,
      VideoStatus videoStatus, List<String> algorithmNames, Long openEventId) {}

  record PlayRequest(@NotNull(message = "请选择实时还是回放") ViewType viewType, OffsetDateTime startAt, OffsetDateTime endAt, Long eventId) {}

  record PlayView(Long viewLogId, String playUrl, OffsetDateTime expiresAt) {}

  record SnapshotView(Long fileId, String url, OffsetDateTime takenAt) {}

  record AlgorithmView(Long id, String name, BigDecimal thresholdPct, boolean enabled, List<Long> cameraIds, BigDecimal accuracyPct,
      int sampleCount, OffsetDateTime lastCapturedAt) {}

  /** cameraIds 不传表示不改。 */
  record AlgorithmRequest(@NotNull(message = "请选择启用还是停用") Boolean enabled,
      @NotNull(message = "请输入报警阈值") @DecimalMin(value = "1", message = "填 1 到 100") @DecimalMax(value = "100", message = "填 1 到 100")
      @Digits(integer = 3, fraction = 2, message = "最多两位小数") BigDecimal thresholdPct,
      List<@NotNull Long> cameraIds) {}

  record RecognitionView(Long id, OffsetDateTime capturedAt, Long cameraId, String cameraName, String location, String algorithmName,
      ResultCode resultCode, boolean abnormal, BigDecimal confidencePct, List<BigDecimal> box, String snapshotUrl, Long eventId,
      String eventNo, ReviewResult reviewResult) {}

  record ReviewRequest(@NotNull(message = "请选择识别对不对") ReviewResult reviewResult) {}

  record PlayHook(String app, String stream, String params) {}

  @GetMapping("/security/summary")
  ApiResponse<Summary> summary() {
    return ApiResponse.ok(service.summary());
  }

  @GetMapping("/cameras")
  ApiResponse<PageResult<CameraView>> cameras(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) Long buildingId, @RequestParam(required = false) DisplayStatus displayStatus, PageQuery q) {
    return ApiResponse.ok(service.cameras(keyword, buildingId, displayStatus, q));
  }

  @GetMapping("/cameras/{id}")
  ApiResponse<CameraView> camera(@PathVariable long id) {
    return ApiResponse.ok(service.camera(id));
  }

  @PostMapping("/cameras/{id}/play")
  ApiResponse<PlayView> play(@PathVariable long id, @Valid @RequestBody PlayRequest q) {
    return ApiResponse.ok(service.play(id, q));
  }

  @LogAction(module = "M08", value = "抓拍")
  @PostMapping("/cameras/{id}/snapshot")
  ApiResponse<SnapshotView> snapshot(@PathVariable long id) {
    return ApiResponse.ok(service.snapshot(id));
  }

  /** 视频服务每次开始播放前来问，回 0 才放行。返回格式是它定的。 */
  @PublicApi
  @PostMapping("/video/hooks/play")
  Map<String, Object> mayPlay(@RequestBody PlayHook q) {
    return service.mayPlay(q) ? Map.of("code", 0) : Map.of("code", -1, "msg", "expired");
  }

  /** 视频服务在有人停止播放后来报，关浏览器、断网也会报。用来记观看结束时间。 */
  @PublicApi
  @PostMapping("/video/hooks/stop")
  Map<String, Object> stopped(@RequestBody PlayHook q) {
    service.stopped(q);
    return Map.of("code", 0);
  }

  @GetMapping("/algorithms")
  ApiResponse<List<AlgorithmView>> algorithms() {
    return ApiResponse.ok(service.algorithms());
  }

  @RequirePermission(Permission.SYSTEM_MANAGE)
  @LogAction(module = "M08", value = "修改识别算法")
  @PutMapping("/algorithms/{id}")
  ApiResponse<AlgorithmView> updateAlgorithm(@PathVariable long id, @Valid @RequestBody AlgorithmRequest q) {
    return ApiResponse.ok(service.updateAlgorithm(id, q));
  }

  @GetMapping("/recognitions")
  ApiResponse<PageResult<RecognitionView>> recognitions(@RequestParam(required = false) String keyword,
      @RequestParam(required = false) Long algorithmId, @RequestParam(required = false) Long cameraId,
      @RequestParam(required = false) ResultCode resultCode, @RequestParam(required = false) OffsetDateTime startAt,
      @RequestParam(required = false) OffsetDateTime endAt, PageQuery q) {
    return ApiResponse.ok(service.recognitions(service.filter(keyword, algorithmId, cameraId, resultCode, startAt, endAt), q));
  }

  @RequirePermission({Permission.SECURITY_VIEW, Permission.DATA_EXPORT})
  @LogAction(module = "M08", value = "导出识别记录")
  @GetMapping("/recognitions/export")
  void export(@RequestParam(required = false) String keyword, @RequestParam(required = false) Long algorithmId,
      @RequestParam(required = false) Long cameraId, @RequestParam(required = false) ResultCode resultCode,
      @RequestParam(required = false) OffsetDateTime startAt, @RequestParam(required = false) OffsetDateTime endAt,
      @RequestParam(required = false) String sort, HttpServletResponse res) throws IOException {
    Filter f = service.filter(keyword, algorithmId, cameraId, resultCode, startAt, endAt);
    ExcelExporter.write(res, "识别记录", List.of(
        new Column<>("时间", 22, RecognitionView::capturedAt),
        new Column<>("摄像机", 22, RecognitionView::cameraName),
        new Column<>("位置", 24, RecognitionView::location),
        new Column<>("算法", 20, RecognitionView::algorithmName),
        new Column<>("识别结果", 16, RecognitionView::resultCode),
        new Column<>("置信度 %", 10, RecognitionView::confidencePct),
        new Column<>("事件编号", 20, RecognitionView::eventNo),
        new Column<>("复核", 12, RecognitionView::reviewResult)),
        p -> service.recognitions(f, new PageQuery(p, PageQuery.MAX_SIZE, sort)));
  }

  @LogAction(module = "M08", value = "复核识别记录")
  @PutMapping("/recognitions/{id}/review")
  ApiResponse<RecognitionView> review(@PathVariable long id, @Valid @RequestBody ReviewRequest q) {
    return ApiResponse.ok(service.review(id, q.reviewResult()));
  }

  @GetMapping("/perimeter-zones")
  ApiResponse<List<Zone>> zones() {
    return ApiResponse.ok(service.zones());
  }
}
