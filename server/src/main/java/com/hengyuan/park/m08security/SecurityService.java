package com.hengyuan.park.m08security;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m08security.Codes.DisplayStatus;
import com.hengyuan.park.m08security.Codes.ReviewResult;
import com.hengyuan.park.m08security.Codes.VideoStatus;
import com.hengyuan.park.m08security.Codes.ViewType;
import com.hengyuan.park.m08security.SecurityController.AlgorithmRequest;
import com.hengyuan.park.m08security.SecurityController.AlgorithmView;
import com.hengyuan.park.m08security.SecurityController.CameraView;
import com.hengyuan.park.m08security.SecurityController.PlayHook;
import com.hengyuan.park.m08security.SecurityController.PlayRequest;
import com.hengyuan.park.m08security.SecurityController.PlayView;
import com.hengyuan.park.m08security.SecurityController.RecognitionView;
import com.hengyuan.park.m08security.SecurityController.SnapshotView;
import com.hengyuan.park.m08security.SecurityMapper.Algorithm;
import com.hengyuan.park.m08security.SecurityMapper.CameraRow;
import com.hengyuan.park.m08security.SecurityMapper.Channel;
import com.hengyuan.park.m08security.SecurityMapper.Filter;
import com.hengyuan.park.m08security.SecurityMapper.Recognition;
import com.hengyuan.park.m08security.SecurityMapper.Summary;
import com.hengyuan.park.m08security.SecurityMapper.ViewLog;
import com.hengyuan.park.m08security.SecurityMapper.Zone;
import com.hengyuan.park.m08security.VideoServer.Ticket;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 摄像机、看视频、算法、识别记录、周界。智慧安防看全园区，不按本人范围过滤（CONTEXT.md 第 2 节）。 */
@Service
class SecurityService {
  private static final Map<String, String> CAMERA_SORT = Map.of("wall", "wall", "name", "name");
  private static final Map<String, String> RECOGNITION_SORT = Map.of("capturedAt", "captured_at");
  private final SecurityMapper mapper;
  private final VideoServer video;
  private final FileService files;
  private final JsonMapper json;

  SecurityService(SecurityMapper mapper, VideoServer video, FileService files, JsonMapper json) {
    this.mapper = mapper;
    this.video = video;
    this.files = files;
    this.json = json;
  }

  Summary summary() {
    OffsetDateTime start = LocalDate.now(JsonConfig.BEIJING).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    return mapper.summary(start, start.plusDays(1));
  }

  PageResult<CameraView> cameras(String keyword, Long buildingId, DisplayStatus status, PageQuery q) {
    Page<CameraRow> page = q.toPage(CAMERA_SORT, "wall");
    return PageResult.of(mapper.cameras(page, strip(keyword), buildingId, status, null, streams()), this::view);
  }

  CameraView camera(long id) {
    List<CameraRow> rows = mapper.cameras(new Page<>(1, 1), null, null, null, id, streams()).getRecords();
    if (rows.isEmpty()) throw BizException.notFound();
    return view(rows.get(0));
  }

  private String streams() {
    return String.join(",", video.liveStreams());
  }

  private CameraView view(CameraRow c) {
    VideoStatus v = !video.connected() ? VideoStatus.NOT_CONNECTED : c.live() ? VideoStatus.LIVE : VideoStatus.NO_STREAM;
    return new CameraView(c.id(), c.deviceId(), c.name(), c.assetNo(), c.location(), c.ptz(), c.displayStatus(), v, split(c.algorithms()),
        c.openEventId());
  }

  private static String strip(String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }

  private static List<String> split(String s) {
    return s == null ? List.of() : List.of(s.split(","));
  }

  /** 给一个 5 分钟内能开始播放的地址，同时记下谁看了哪台。 */
  @Transactional
  PlayView play(long cameraId, PlayRequest q) {
    Channel c = require(cameraId);
    video.requireConnected();
    if (q.viewType() == ViewType.PLAYBACK) throw new BizException(ErrorCode.UPSTREAM_DOWN, "录像还没接入");
    CurrentUser me = Auth.user();
    ViewLog log = new ViewLog();
    log.userId = me.id();
    log.realName = me.realName();
    log.cameraId = c.id();
    log.cameraName = c.name();
    log.viewType = q.viewType();
    log.eventId = q.eventId();
    mapper.insertViewLog(log);
    VideoServer.PlayUrl url = video.playUrl(c.stream(), log.id);
    return new PlayView(log.id, url.url(), url.expiresAt());
  }

  /** 抓图和存图都不在事务里。 */
  SnapshotView snapshot(long cameraId) {
    Channel c = require(cameraId);
    byte[] image = video.snapshot(c.stream());
    OffsetDateTime now = OffsetDateTime.now();
    Long file = files.save(CameraRegistry.SNAPSHOT, c.id(), c.name() + ".jpg", image, now, Auth.user().id());
    LogTarget.set("摄像机", c.id().toString(), c.name());
    return new SnapshotView(file, url(file), now);
  }

  private Channel require(long cameraId) {
    Channel c = mapper.channel(cameraId);
    if (c == null) throw BizException.notFound();
    return c;
  }

  private static String url(Long fileId) {
    return fileId == null ? null : "/api/v1/files/" + fileId;
  }

  List<AlgorithmView> algorithms() {
    return mapper.algorithms(null).stream().map(SecurityService::view).toList();
  }

  /** 复核太少时一两条就让准确率大起大落，先不算。条数待确认，见 docs/01 的 Q26。 */
  private static final int MIN_SAMPLES = 20;

  /** 准确率按人工复核过的记录算。 */
  private static AlgorithmView view(Algorithm a) {
    BigDecimal accuracy = a.sampleCount() < MIN_SAMPLES ? null
        : BigDecimal.valueOf(a.correctCount() * 100L).divide(BigDecimal.valueOf(a.sampleCount()), 1, RoundingMode.HALF_UP);
    List<Long> cameras = split(a.cameraIds()).stream().map(Long::valueOf).toList();
    return new AlgorithmView(a.id(), a.name(), pct(a.threshold()), a.enabled(), cameras, accuracy, a.sampleCount(), a.lastCapturedAt());
  }

  private static BigDecimal pct(BigDecimal ratio) {
    return ratio == null ? null : new BigDecimal(ratio.movePointRight(2).stripTrailingZeros().toPlainString());
  }

  @Transactional
  AlgorithmView updateAlgorithm(long id, AlgorithmRequest q) {
    if (mapper.updateAlgorithm(id, q.enabled(), q.thresholdPct().movePointLeft(2), Auth.user().id()) == 0) throw BizException.notFound();
    if (q.cameraIds() != null) {
      Set<Long> ids = new HashSet<>(q.cameraIds());
      mapper.clearCameras(id);
      if (!ids.isEmpty() && mapper.assignCameras(id, ids) != ids.size()) {
        throw BizException.field("cameraIds", "有摄像机已经删掉了，请刷新后重选");
      }
    }
    AlgorithmView v = view(mapper.algorithms(id).get(0));
    LogTarget.set("识别算法", String.valueOf(id),
        v.name() + (v.enabled() ? " 启用" : " 停用") + "，报警阈值 " + v.thresholdPct() + "%，摄像机 " + v.cameraIds().size() + " 台");
    return v;
  }

  PageResult<RecognitionView> recognitions(Filter f, PageQuery q) {
    Page<Recognition> page = q.toPage(RECOGNITION_SORT, "-capturedAt");
    return PageResult.of(mapper.recognitions(page, f), this::view);
  }

  Filter filter(String keyword, Long algorithmId, Long cameraId, Codes.ResultCode code, OffsetDateTime startAt, OffsetDateTime endAt) {
    return new Filter(strip(keyword), algorithmId, cameraId, code, startAt, endAt);
  }

  private RecognitionView view(Recognition r) {
    List<BigDecimal> box = r.box() == null ? null : json.readValue(r.box(), new TypeReference<>() {});
    return new RecognitionView(r.id(), r.capturedAt(), r.cameraId(), r.cameraName(), r.location(), r.algorithmName(), r.resultCode(),
        r.resultCode().category != null, pct(r.confidence()), box, url(r.snapshotFileId()), r.eventId(), r.eventNo(), r.reviewResult());
  }

  @Transactional
  RecognitionView review(long id, ReviewResult result) {
    if (mapper.review(id, result, Auth.user().id()) == 0) throw BizException.notFound();
    RecognitionView v = view(mapper.recognition(id));
    LogTarget.set("识别记录", String.valueOf(id), v.cameraName() + " " + v.resultCode().text() + "，" + result.text());
    return v;
  }

  List<Zone> zones() {
    return mapper.zones();
  }

  boolean mayPlay(PlayHook q) {
    Ticket t = ticket(q);
    return t != null && !t.expired();
  }

  void stopped(PlayHook q) {
    Ticket t = ticket(q);
    if (t != null) mapper.endViewLog(t.viewLogId());
  }

  private Ticket ticket(PlayHook q) {
    if (!"live".equals(q.app()) || q.params() == null) return null;
    String token = Stream.of(q.params().split("&")).filter(p -> p.startsWith("token=")).map(p -> p.substring(6)).findFirst().orElse(null);
    return video.ticket(q.stream(), token);
  }
}
