package com.hengyuan.park.m04event;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.EventAccess;
import com.hengyuan.park.m04event.Tables.Event;
import com.hengyuan.park.m04event.Tables.EventMapper;
import org.springframework.stereotype.Component;

/** 和事件详情同一条规则：能看事件，并且在自己的数据范围里。 */
@Component
class EventAccessImpl implements EventAccess {
  private final EventMapper events;

  EventAccessImpl(EventMapper events) {
    this.events = events;
  }

  @Override
  public boolean canRead(long eventId, CurrentUser user) {
    if (!user.can(Permission.EVENT_VIEW)) return false;
    Event e = events.selectById(eventId);
    return e != null && user.canSeeOwnedBy(e.assigneeId);
  }
}
