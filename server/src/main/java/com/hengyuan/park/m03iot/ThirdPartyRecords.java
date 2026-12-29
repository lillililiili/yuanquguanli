package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.contract.PassageReceived;
import com.hengyuan.park.common.contract.RecognitionReceived;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.TransactionException;
import tools.jackson.databind.JsonNode;

/**
 * 过闸记录和视频识别结果。这里只检查格式、存抓拍图，记录归 M09、M08 存。
 * 数据库暂时用不了时往外抛，整条消息会重来，所以收的一方要按 recordNo 去重。
 */
@Service
class ThirdPartyRecords {
  private static final Logger log = LoggerFactory.getLogger(ThirdPartyRecords.class);
  private final ApplicationEventPublisher events;
  private final Snapshots snapshots;

  ThirdPartyRecords(ApplicationEventPublisher events, Snapshots snapshots) {
    this.events = events;
    this.snapshots = snapshots;
  }

  void passages(String gateway, JsonNode items) {
    each(gateway, "过闸记录", "recordNo", items, i -> new PassageReceived(gateway, must(i, "recordNo"), must(i, "gateCode"),
        oneOf(i, "direction", Set.of("IN", "OUT")), oneOf(i, "subjectType", Set.of("PERSON", "VEHICLE")),
        oneOf(i, "method", Set.of("FACE", "CARD", "PLATE", "VISITOR_QR")), oneOf(i, "result", Set.of("PASSED", "DENIED", "ALARM")),
        text(i, "denyReason"), text(i, "personNo"), text(i, "visitToken"), text(i, "plateNo"), text(i, "spaceNo"),
        time(i, "passedAt")));
  }

  void recognitions(String gateway, JsonNode items) {
    each(gateway, "识别结果", "recordNo", items, i -> {
      JsonNode c = i.path("confidencePct");
      BigDecimal confidence = c.isNumber() ? c.decimalValue() : null;
      if (confidence != null && (confidence.signum() < 0 || confidence.compareTo(new BigDecimal(100)) > 0)) {
        throw new IllegalArgumentException("confidencePct 要在 0 到 100 之间");
      }
      String no = must(i, "recordNo");
      String camera = must(i, "cameraChannelNo");
      String algorithm = must(i, "algorithmCode");
      String result = must(i, "resultCode");
      OffsetDateTime at = time(i, "capturedAt");
      // 别的都没问题才存图
      return new RecognitionReceived(gateway, no, camera, algorithm, result, confidence, box(i.path("box")),
          snapshots.save(gateway, no, camera, algorithm, result, at, i.path("snapshot")), at);
    });
  }

  interface Reader {
    Object read(JsonNode item);
  }

  /** 一条一条处理，坏的记日志跳过。noField 是编号那一项的名字，写日志用。 */
  void each(String gateway, String what, String noField, JsonNode items, Reader reader) {
    for (JsonNode i : items) {
      try {
        events.publishEvent(reader.read(i));
      } catch (DataAccessResourceFailureException | TransientDataAccessException | TransactionException e) {
        throw e;
      } catch (IllegalArgumentException e) {
        log.warn("网关 {} 的{} {} 没有收：{}", gateway, what, i.path(noField).asString("（没有编号）"), e.getMessage());
      } catch (RuntimeException e) {
        log.error("网关 {} 的{}处理失败，已跳过 {}", gateway, what, i.path(noField).asString(""), e);
      }
    }
  }

  private static String text(JsonNode i, String field) {
    return text(i, field, 200);
  }

  private static String text(JsonNode i, String field, int max) {
    String s = i.path(field).asString("").strip();
    if (s.length() > max) throw new IllegalArgumentException(field + " 太长");
    return s.isEmpty() ? null : s;
  }

  static String must(JsonNode i, String field) {
    return must(i, field, 200);
  }

  static String must(JsonNode i, String field, int max) {
    String s = text(i, field, max);
    if (s == null) throw new IllegalArgumentException("缺少 " + field);
    return s;
  }

  static String oneOf(JsonNode i, String field, Set<String> allowed) {
    String s = must(i, field);
    if (!allowed.contains(s)) throw new IllegalArgumentException(field + " 不认识：" + s);
    return s;
  }

  static OffsetDateTime zoned(JsonNode i, String field) {
    String s = must(i, field);
    try {
      return OffsetDateTime.parse(s);
    } catch (DateTimeParseException e) {
      throw new IllegalArgumentException(field + " 不是带时区的时间：" + s);
    }
  }

  /** 已经发生的时间，不能比现在晚。 */
  static OffsetDateTime time(JsonNode i, String field) {
    OffsetDateTime t = zoned(i, field);
    if (t.isAfter(OffsetDateTime.now().plus(ReadingIngest.FAST))) throw new IllegalArgumentException(field + " 比平台时间快，请校准时钟");
    return t;
  }

  private static List<BigDecimal> box(JsonNode b) {
    if (!b.isArray() || b.size() != 4) return null;
    List<BigDecimal> v = Stream.of(0, 1, 2, 3).map(n -> b.get(n).isNumber() ? b.get(n).decimalValue() : BigDecimal.TWO).toList();
    return v.stream().allMatch(x -> x.signum() >= 0 && x.compareTo(BigDecimal.ONE) <= 0) ? v : null;
  }
}
