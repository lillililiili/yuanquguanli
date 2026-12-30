package com.hengyuan.park.m04event;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.m04event.Tables.Notification;
import com.hengyuan.park.m04event.Tables.NotificationMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 页头铃铛：自己的站内通知。 */
@RestController
@RequestMapping("/api/v1/notifications")
@LoginOnly
class NotificationController {
  private static final Map<String, String> SORTABLE = Map.of("createdAt", "created_at");
  private final NotificationMapper mapper;

  NotificationController(NotificationMapper mapper) {
    this.mapper = mapper;
  }

  record NotificationView(Long id, String title, String content, String bizType, Long bizId, OffsetDateTime createdAt,
      OffsetDateTime readAt) {}

  /** 都不传就是全部标成已读。传 bizType 和 bizId 是把这张单据的通知都标成已读，打开单据时用。 */
  record ReadRequest(@Size(min = 1, max = 100, message = "一次 1 到 100 条") List<Long> ids, String bizType, Long bizId) {}

  record Unread(long unreadCount) {}

  @GetMapping
  ApiResponse<PageResult<NotificationView>> list(@RequestParam(required = false) Boolean unread, PageQuery q) {
    Page<Notification> page = q.toPage(SORTABLE, "-createdAt");
    mapper.selectPage(page, Wrappers.<Notification>query().eq("receiver_id", Auth.user().id()).eq("channel", "IN_APP")
        .isNull(Boolean.TRUE.equals(unread), "read_at").isNotNull(Boolean.FALSE.equals(unread), "read_at"));
    return ApiResponse.ok(PageResult.of(page,
        n -> new NotificationView(n.id, n.title, n.content, n.bizType, n.bizId, n.createdAt, n.readAt)));
  }

  @PutMapping("/read")
  ApiResponse<Unread> read(@Valid @RequestBody ReadRequest q) {
    long me = Auth.user().id();
    mapper.update(Wrappers.<Notification>update().set("read_at", OffsetDateTime.now()).set("updated_at", OffsetDateTime.now())
        .eq("receiver_id", me).isNull("read_at").in(q.ids() != null, "id", q.ids())
        .eq(q.bizType() != null, "biz_type", q.bizType()).eq(q.bizId() != null, "biz_id", q.bizId()));
    return ApiResponse.ok(new Unread(mapper.selectCount(Wrappers.<Notification>query().eq("receiver_id", me)
        .eq("channel", "IN_APP").isNull("read_at"))));
  }
}
