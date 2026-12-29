package com.hengyuan.park.common.db;

import com.baomidou.mybatisplus.annotation.TableLogic;
import java.time.OffsetDateTime;

/** 能删除的表用这个。删除只填时间，查询自动跳过已删的。 */
public abstract class SoftDeleteEntity extends BaseEntity {
  @TableLogic(value = "null", delval = "now()")
  public OffsetDateTime deletedAt;
}
