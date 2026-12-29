package com.hengyuan.park.common.file;

import com.baomidou.mybatisplus.annotation.TableName;
import com.hengyuan.park.common.db.BaseEntity;
import java.time.OffsetDateTime;

@TableName("files")
public class FileEntity extends BaseEntity {
  public String bizType;
  public Long bizId;
  public String fileName;
  public String mimeType;
  public Long sizeBytes;
  public String sha256;
  public String storageKey;
  public Long uploadedBy;
  public OffsetDateTime takenAt;

  // 只给 lambda 条件用
  Long getBizId() {
    return bizId;
  }

  String getBizType() {
    return bizType;
  }

  Long getUploadedBy() {
    return uploadedBy;
  }
}
