package com.hengyuan.park.m08security;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.Set;
import java.util.TreeSet;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 转视频流的 ZLMediaKit。摄像机的流都放在 live 这个应用下，流名称是 cameras.stream_id，没填用通道号。
 * 浏览器拿带签名的地址直接去它那里看，它开始播放时回来问地址有没有效，停止播放时回来说一声。
 */
@Component
class VideoServer {
  private static final Logger log = LoggerFactory.getLogger(VideoServer.class);
  private static final Duration VALID = Duration.ofMinutes(5);
  private static final long CACHE_NANOS = Duration.ofSeconds(5).toNanos();

  private record Streams(Set<String> names, long at) {}

  private final VideoProperties config;
  private final JsonMapper json;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
  private volatile Streams cached;

  VideoServer(VideoProperties config, JsonMapper json) {
    this.config = config;
    this.json = json;
  }

  boolean connected() {
    return config.connected();
  }

  void requireConnected() {
    if (!connected()) throw new BizException(ErrorCode.UPSTREAM_DOWN, "视频还没接入");
  }

  /** 现在有画面的流。查一次管 5 秒；没接入或没响应时为空。 */
  Set<String> liveStreams() {
    if (!connected()) return Set.of();
    Streams c = cached;
    if (c == null || System.nanoTime() - c.at > CACHE_NANOS) {
      c = new Streams(fetchStreams(), System.nanoTime());
      cached = c;
    }
    return c.names;
  }

  private Set<String> fetchStreams() {
    Set<String> names = new TreeSet<>();
    try {
      JsonNode r = json.readTree(call("getMediaList", "&app=live&schema=fmp4", Duration.ofSeconds(3)).body());
      if (r.path("code").asInt(-1) != 0) log.warn("视频服务没有返回流清单：{}", r.path("msg").asString(""));
      for (JsonNode m : r.path("data")) names.add(m.path("stream").asString());
    } catch (BizException e) {
      log.warn("视频服务没有响应");
    }
    return names;
  }

  record PlayUrl(String url, OffsetDateTime expiresAt) {}

  PlayUrl playUrl(String stream, long viewLogId) {
    OffsetDateTime until = OffsetDateTime.now().plus(VALID);
    return new PlayUrl(trim(config.publicUrl()) + "/live/" + encode(stream) + ".live.mp4?token=" + sign(stream, until.toEpochSecond(), viewLogId), until);
  }

  /** @param viewLogId 观看记录的编号，后端自己抓图时是 0 */
  record Ticket(long until, long viewLogId) {
    boolean expired() {
      return until < OffsetDateTime.now().toEpochSecond();
    }
  }

  /** 播放地址是不是这里给的，不是返回 null。token 是“到期秒数.观看记录编号.签名”。 */
  Ticket ticket(String stream, String token) {
    if (!connected() || stream == null || token == null) return null;
    String[] p = token.split("\\.");
    if (p.length != 3) return null;
    try {
      Ticket t = new Ticket(Long.parseLong(p[0]), Long.parseLong(p[1]));
      return MessageDigest.isEqual(sign(stream, t.until, t.viewLogId).getBytes(StandardCharsets.UTF_8),
          token.getBytes(StandardCharsets.UTF_8)) ? t : null;
    } catch (NumberFormatException e) {
      return null;
    }
  }

  /** 抓一张现在的画面。 */
  byte[] snapshot(String stream) {
    String url = "rtsp://127.0.0.1:554/live/" + encode(stream) + "?token=" + sign(stream, OffsetDateTime.now().plus(VALID).toEpochSecond(), 0);
    HttpResponse<byte[]> r = call("getSnap", "&timeout_sec=8&expire_sec=1&url=" + encode(url), Duration.ofSeconds(12));
    if (r.statusCode() != 200 || !r.headers().firstValue("Content-Type").orElse("").startsWith("image/")) {
      throw new BizException(ErrorCode.UPSTREAM_DOWN, "没有抓到画面，请重试");
    }
    return r.body();
  }

  private HttpResponse<byte[]> call(String api, String query, Duration timeout) {
    requireConnected();
    URI uri = URI.create(trim(config.apiUrl()) + "/index/api/" + api + "?secret=" + encode(config.secret()) + query);
    try {
      return http.send(HttpRequest.newBuilder(uri).timeout(timeout).build(), HttpResponse.BodyHandlers.ofByteArray());
    } catch (IOException e) {
      throw new BizException(ErrorCode.UPSTREAM_DOWN, "视频服务没有响应，请稍后重试");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new BizException(ErrorCode.UPSTREAM_DOWN, "视频服务没有响应，请稍后重试");
    }
  }

  private String sign(String stream, long until, long viewLogId) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(config.secret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      byte[] code = mac.doFinal(("play:" + until + ":" + viewLogId + ":" + stream).getBytes(StandardCharsets.UTF_8));
      return until + "." + viewLogId + "." + HexFormat.of().formatHex(code);
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  private static String trim(String url) {
    return url.replaceAll("/+$", "");
  }

  private static String encode(String s) {
    return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
  }
}
