package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.contract.RecognitionLog;
import com.hengyuan.park.common.file.FileService;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Base64;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** 识别结果带的抓拍图，存进对象存储。图有问题只写日志，识别记录照收。 */
@Component
class Snapshots {
  static final int MAX_BYTES = 600 * 1024;
  /** 存储没响应时歇一会儿。所有网关的消息排一个队，每张图都等超时会拖住读数。 */
  private static final Duration REST = Duration.ofMinutes(1);
  private static final Logger log = LoggerFactory.getLogger(Snapshots.class);
  private final FileService files;
  private final RecognitionLog recognitions;
  private volatile Instant restUntil = Instant.MIN;

  Snapshots(FileService files, RecognitionLog recognitions) {
    this.files = files;
    this.recognitions = recognitions;
  }

  /** 不要在事务里调。@return 文件编号；没带图、图不能用、这条记录不会存，都返回 null */
  Long save(String gateway, String recordNo, String camera, String algorithm, String result, OffsetDateTime capturedAt,
      JsonNode snapshot) {
    if (snapshot.isMissingNode() || snapshot.isNull() || !recognitions.wants(gateway, recordNo, camera, algorithm, result)) return null;
    String wrong;
    try {
      byte[] image = decode(snapshot);
      if (Instant.now().isBefore(restUntil)) throw new IllegalArgumentException("附件存储刚才没有响应，先不存");
      return files.save("camera_snapshot", null, camera + ".jpg", image, capturedAt, null);
    } catch (IllegalArgumentException e) {
      wrong = e.getMessage();
    } catch (BizException e) {
      restUntil = Instant.now().plus(REST);
      wrong = e.getMessage();
    }
    log.warn("网关 {} 的识别结果 {} 没有存图：{}", gateway, recordNo, wrong);
    return null;
  }

  private static byte[] decode(JsonNode snapshot) {
    if (!snapshot.isString()) throw new IllegalArgumentException("snapshot 要写 base64 文字");
    String text = snapshot.asString();
    if (text.length() > (MAX_BYTES + 2) / 3 * 4) throw new IllegalArgumentException("图超过 600 KB");
    byte[] image;
    try {
      image = Base64.getDecoder().decode(text);
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("snapshot 不是正确的 base64");
    }
    if (!isJpeg(image)) throw new IllegalArgumentException("不是 JPEG，或者图坏了");
    return image;
  }

  /** 只读图头里的宽高，不整张解开。不用 createImageInputStream，它会往磁盘写临时文件。 */
  private static boolean isJpeg(byte[] image) {
    ImageReader reader = ImageIO.getImageReadersByFormatName("jpeg").next();
    try (ImageInputStream in = new MemoryCacheImageInputStream(new ByteArrayInputStream(image))) {
      reader.setInput(in, true, true);
      return reader.getWidth(0) > 0 && reader.getHeight(0) > 0;
    } catch (IOException | RuntimeException e) {
      return false;
    } finally {
      reader.dispose();
    }
  }
}
