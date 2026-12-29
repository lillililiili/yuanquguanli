package com.hengyuan.park.common.file;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Tokens;
import java.io.InputStream;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.core.exception.SdkException;

@Service
public class FileService {
  private static final Logger log = LoggerFactory.getLogger(FileService.class);
  private static final Set<String> BIZ_TYPES = Set.of("event", "work_order", "camera_snapshot", "report");
  private final FileMapper mapper;
  private final FileStorage storage;
  private final Map<String, BizFileAccess> access;

  FileService(FileMapper mapper, FileStorage storage, List<BizFileAccess> access) {
    this.mapper = mapper;
    this.storage = storage;
    this.access = access.stream().collect(Collectors.toMap(BizFileAccess::bizType, Function.identity()));
  }

  FileEntity upload(String bizType, String fileName, byte[] body, OffsetDateTime takenAt, CurrentUser user) {
    return store(bizType, null, fileName, body, takenAt, user.id());
  }

  /**
   * 后端自己存一个附件，返回编号。例：设备报来的抓拍图、算法结果图。不要在事务里调。
   *
   * @param bizId 还不知道挂到哪张单据时填 null，之后调 attach；24 小时没挂上会清掉
   * @param uploadedBy 系统存的填 null
   */
  public Long save(String bizType, Long bizId, String fileName, byte[] body, OffsetDateTime takenAt, Long uploadedBy) {
    return store(bizType, bizId, fileName, body, takenAt, uploadedBy).id;
  }

  /** 先传文件，再写表。写表失败时留下的孤儿文件没有记录，不会被看到。 */
  private FileEntity store(String bizType, Long bizId, String fileName, byte[] body, OffsetDateTime takenAt, Long uploadedBy) {
    if (!BIZ_TYPES.contains(bizType)) throw BizException.field("bizType", "不支持这种附件");
    if (body.length == 0) throw BizException.field("file", "文件是空的");
    String mime = sniff(body, fileName);
    if (mime == null) throw BizException.field("file", "只能传 JPG、PNG、WebP、PDF、Word、Excel");
    FileEntity f = new FileEntity();
    f.bizType = bizType;
    f.bizId = bizId;
    f.fileName = clean(fileName);
    f.mimeType = mime;
    f.sizeBytes = (long) body.length;
    f.sha256 = Tokens.sha256(body);
    f.storageKey = LocalDate.now().toString().replace('-', '/') + "/" + UUID.randomUUID();
    f.uploadedBy = uploadedBy;
    f.takenAt = takenAt;
    call(() -> {
      storage.put(f.storageKey, body, mime);
      return null;
    });
    mapper.insert(f);
    return f;
  }

  /** 把系统存的附件挂到单据上，要在单据的事务里调。只挂系统存的、还没挂过的，其余不动。 */
  public void attach(long fileId, String bizType, long bizId) {
    mapper.update(Wrappers.<FileEntity>lambdaUpdate().set(FileEntity::getBizId, bizId)
        .set(FileEntity::getUpdatedAt, OffsetDateTime.now()).eq(FileEntity::getId, fileId)
        .eq(FileEntity::getBizType, bizType).isNull(FileEntity::getBizId).isNull(FileEntity::getUploadedBy));
  }

  /** 保存单据时调用，把刚上传的附件挂上去。只能挂自己传的、还没挂过的。要在单据的事务里调。 */
  public void bind(Collection<Long> fileIds, String bizType, long bizId, CurrentUser user) {
    if (fileIds == null || fileIds.isEmpty()) return;
    Set<Long> ids = Set.copyOf(fileIds);
    int n = mapper.update(Wrappers.<FileEntity>lambdaUpdate().set(FileEntity::getBizId, bizId)
        .set(FileEntity::getUpdatedAt, OffsetDateTime.now()).in(FileEntity::getId, ids)
        .eq(FileEntity::getBizType, bizType).isNull(FileEntity::getBizId).eq(FileEntity::getUploadedBy, user.id()));
    if (n != ids.size()) throw BizException.field("fileIds", "附件已失效，请重新上传");
  }

  /** 一张单据的全部附件，按上传先后排。能不能看由调用的模块先查好。 */
  public List<FileController.FileView> of(String bizType, long bizId) {
    return mapper.selectList(Wrappers.<FileEntity>lambdaQuery().eq(FileEntity::getBizType, bizType)
        .eq(FileEntity::getBizId, bizId).orderByAsc(FileEntity::getId)).stream().map(FileController.FileView::of).toList();
  }

  /** 读已经挂到单据上的附件，打包归档时用。用完要关；不要在事务里调。能不能看由调用的模块先查好。 */
  public InputStream open(long fileId) {
    FileEntity f = mapper.selectById(fileId);
    if (f == null || f.bizId == null) throw BizException.notFound();
    return open(f);
  }

  FileEntity require(long id, CurrentUser user) {
    FileEntity f = mapper.selectById(id);
    if (f == null) throw BizException.notFound();
    BizFileAccess a = access.get(f.bizType);
    boolean ok = f.bizId == null ? Objects.equals(f.uploadedBy, user.id()) : a != null && a.canRead(f.bizId, f.id, user);
    if (!ok) throw BizException.notFound();
    return f;
  }

  InputStream open(FileEntity f) {
    return call(() -> storage.open(f.storageKey));
  }

  /** 传了但超过 24 小时没用上的附件，每小时清一次。先删记录，再删文件。 */
  @Scheduled(cron = "0 17 * * * *")
  void cleanUnused() {
    List<FileEntity> old = mapper.selectList(Wrappers.<FileEntity>lambdaQuery().isNull(FileEntity::getBizId)
        .lt(FileEntity::getCreatedAt, OffsetDateTime.now().minusHours(24)).last("LIMIT 500"));
    for (FileEntity f : old) {
      int n = mapper.delete(Wrappers.<FileEntity>lambdaQuery().eq(FileEntity::getId, f.id).isNull(FileEntity::getBizId));
      if (n == 0) continue; // 刚好被用上了
      try {
        storage.delete(f.storageKey);
      } catch (SdkException e) {
        log.warn("附件文件没删掉：{}", f.storageKey, e);
      }
    }
  }

  private interface Call<T> {
    T run();
  }

  private static <T> T call(Call<T> c) {
    try {
      return c.run();
    } catch (SdkException e) {
      log.error("附件存储出错", e);
      throw new BizException(ErrorCode.UPSTREAM_DOWN, "附件存储没有响应，请稍后重试");
    }
  }

  /** 看文件内容判断类型，不信浏览器报的，也不信扩展名。 */
  static String sniff(byte[] b, String name) {
    if (starts(b, 0xFF, 0xD8, 0xFF)) return "image/jpeg";
    if (starts(b, 0x89, 'P', 'N', 'G')) return "image/png";
    if (starts(b, 'R', 'I', 'F', 'F') && b.length > 12 && new String(b, 8, 4).equals("WEBP")) return "image/webp";
    if (starts(b, '%', 'P', 'D', 'F')) return "application/pdf";
    if (starts(b, 'P', 'K', 3, 4)) {
      String n = name == null ? "" : name.toLowerCase();
      if (n.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      if (n.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    }
    return null;
  }

  private static boolean starts(byte[] b, int... head) {
    if (b.length < head.length) return false;
    for (int i = 0; i < head.length; i++) if ((b[i] & 0xFF) != head[i]) return false;
    return true;
  }

  private static String clean(String name) {
    String n = name == null ? "" : name.replaceAll(".*[/\\\\]", "").replaceAll("\\p{Cntrl}", "").strip();
    if (n.isEmpty()) return "附件";
    return n.length() > 200 ? n.substring(n.length() - 200) : n;
  }
}
