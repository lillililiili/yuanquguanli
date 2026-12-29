package com.hengyuan.park.m04event;

import com.hengyuan.park.common.contract.SystemSettings;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.ws.PushHub;
import com.hengyuan.park.m04event.Enums.Channel;
import com.hengyuan.park.m04event.Tables.Notification;
import com.hengyuan.park.m04event.Tables.NotificationMapper;
import java.util.Collection;
import java.util.Map;
import org.springframework.stereotype.Service;

/** 站内通知，系统设置里关了就不发。短信等 docs/01 的 Q09 定了再接。 */
@Service
class NotificationService implements Notifier {
  private final NotificationMapper mapper;
  private final UserDirectory users;
  private final PushHub push;
  private final SystemSettings settings;

  NotificationService(NotificationMapper mapper, UserDirectory users, PushHub push, SystemSettings settings) {
    this.mapper = mapper;
    this.users = users;
    this.push = push;
    this.settings = settings;
  }

  @Override
  public void send(String bizType, long bizId, Collection<Long> receiverIds, String title, String content) {
    if (!settings.notifyChannels().contains(Channel.IN_APP.name())) return;
    for (Long id : receiverIds.stream().distinct().sorted().toList()) {
      UserBrief u = users.find(id);
      if (u == null) continue;
      Notification n = new Notification();
      n.bizType = bizType;
      n.bizId = bizId;
      n.receiverId = id;
      n.receiverNameSnapshot = u.realName();
      n.channel = Channel.IN_APP;
      n.title = cut(title, 120);
      n.content = cut(content, 500);
      if (mapper.send(n) > 0) {
        push.publish("notification", "created", null, Map.of("title", n.title), c -> c.id() == id);
      }
    }
  }

  static String cut(String s, int max) {
    return s.length() <= max ? s : s.substring(0, max - 1) + "…";
  }
}
