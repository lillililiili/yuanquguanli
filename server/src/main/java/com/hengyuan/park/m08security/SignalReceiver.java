package com.hengyuan.park.m08security;

import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.AlarmReporter.Signal;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.common.contract.RecognitionReceived;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.m08security.Codes.ResultCode;
import com.hengyuan.park.m08security.SecurityMapper.AlgorithmBrief;
import com.hengyuan.park.m08security.SecurityMapper.Channel;
import com.hengyuan.park.m08security.SecurityMapper.NewRecognition;
import com.hengyuan.park.m08security.SecurityMapper.ZoneAlarm;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/** 收两样东西：视频识别结果，周界围栏的报警和布防状态。 */
@Component
class SignalReceiver {
  private static final Logger log = LoggerFactory.getLogger(SignalReceiver.class);
  /** 晚到超过这么久的算补传，只存历史，不报警。 */
  private static final Duration LATE = Duration.ofMinutes(10);
  static final String ALARM_POINT = "ALARM";
  static final String ARMED_POINT = "ARMED";
  private final SecurityMapper mapper;
  private final AlarmReporter alarms;
  private final FileService files;
  private final JsonMapper json;
  private final TransactionTemplate tx;

  SignalReceiver(SecurityMapper mapper, AlarmReporter alarms, FileService files, JsonMapper json, PlatformTransactionManager manager) {
    this.mapper = mapper;
    this.alarms = alarms;
    this.files = files;
    this.json = json;
    this.tx = new TransactionTemplate(manager);
    this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  /** 看不懂的、算法停用的、没给这台摄像机开这个算法的，都不存。 */
  @EventListener
  @Transactional
  public void on(RecognitionReceived e) {
    ResultCode result = resultOf(e.resultCode());
    Channel camera = mapper.channelByNo(e.cameraChannelNo());
    AlgorithmBrief algorithm = mapper.algorithmByCode(e.algorithmCode());
    if (result == null || camera == null || algorithm == null || e.capturedAt() == null || e.recordNo() == null || !valid(e)) {
      log.warn("识别结果看不懂，没有存：{} {} 摄像机 {} 算法 {} 结果 {}", e.source(), e.recordNo(), e.cameraChannelNo(),
          e.algorithmCode(), e.resultCode());
      return;
    }
    if (!algorithm.enabled() || !mapper.assigned(camera.id(), algorithm.id())) return;

    NewRecognition r = new NewRecognition();
    r.recordNo = recordNo(e.source(), e.recordNo());
    r.cameraId = camera.id();
    r.algorithmId = algorithm.id();
    r.cameraName = camera.name();
    r.location = camera.location();
    r.resultCode = result;
    r.confidence = e.confidencePct() == null ? null : e.confidencePct().movePointLeft(2).setScale(4, RoundingMode.HALF_UP);
    r.box = e.box() == null ? null : json.writeValueAsString(e.box());
    r.snapshotFileId = e.snapshotFileId();
    r.capturedAt = e.capturedAt();
    if (mapper.insertRecognition(r) == 0) return;
    if (r.snapshotFileId != null) files.attach(r.snapshotFileId, CameraRegistry.SNAPSHOT, r.cameraId);

    boolean sure = e.confidencePct() == null || e.confidencePct().movePointLeft(2).compareTo(algorithm.threshold()) >= 0;
    if (result.category == null || !sure || late(e.capturedAt())) return;
    alarms.report(new Signal("M08", r.recordNo, result.category, result.level, result.text(),
        algorithm.name() + (r.confidence == null ? "" : "，置信度 " + percent(r.confidence)), camera.deviceId(), null, null, null,
        r.capturedAt));
  }

  private static ResultCode resultOf(String code) {
    for (ResultCode r : ResultCode.values()) if (r.name().equals(code)) return r;
    return null;
  }

  /** 置信度 0～100；位置是 4 个 0～1 的数。 */
  private static boolean valid(RecognitionReceived e) {
    return (e.confidencePct() == null || within(e.confidencePct(), 100))
        && (e.box() == null || (e.box().size() == 4 && e.box().stream().allMatch(x -> x != null && within(x, 1))));
  }

  private static boolean within(BigDecimal v, int max) {
    return v.signum() >= 0 && v.compareTo(BigDecimal.valueOf(max)) <= 0;
  }

  private static String percent(BigDecimal ratio) {
    return ratio.movePointRight(2).setScale(1, RoundingMode.HALF_UP) + "%";
  }

  /** 存在 recognition_records.source_record_no 里的编号。 */
  static String recordNo(String source, String no) {
    String s = source + ":" + no;
    return s.length() > 80 ? Tokens.sha256(s) : s;
  }

  private static boolean late(OffsetDateTime at) {
    return at.isBefore(OffsetDateTime.now().minus(LATE));
  }

  /** 周界设备的两个测点：ALARM 1 报警 0 恢复，ARMED 1 布防 0 撤防。出错只写日志，不影响别的读数。 */
  @EventListener
  public void on(ReadingsReceived batch) {
    List<Reading> mine = batch.items().stream().filter(r -> !r.backfilled() && r.value() != null && !"MISSING".equals(r.quality())
        && (ALARM_POINT.equals(r.pointCode()) || ARMED_POINT.equals(r.pointCode()))).toList();
    for (Reading r : mine) {
      try {
        tx.executeWithoutResult(s -> perimeter(r));
      } catch (RuntimeException e) {
        log.error("周界读数没处理成，设备 {}", r.deviceId(), e);
      }
    }
  }

  private void perimeter(Reading r) {
    boolean on = r.value().signum() > 0;
    if (ARMED_POINT.equals(r.pointCode())) {
      mapper.setArmed(r.deviceId(), on);
      return;
    }
    for (ZoneAlarm z : mapper.lockZones(r.deviceId())) {
      if (on && z.alarmSignalNo() == null && z.armed() && !late(r.collectedAt())) {
        String no = "Z" + z.id() + "-" + r.collectedAt().toInstant().toEpochMilli();
        mapper.setZoneAlarm(z.id(), no, r.collectedAt());
        alarms.report(new Signal("PERIMETER", no, "SECURITY", "URGENT", z.name() + "报警", z.code() + " 防区报警", r.deviceId(),
            null, null, null, r.collectedAt()));
      } else if (!on && z.alarmSignalNo() != null) {
        mapper.setZoneAlarm(z.id(), null, null);
        alarms.recovered("PERIMETER", z.alarmSignalNo(), r.collectedAt());
      }
    }
  }
}
