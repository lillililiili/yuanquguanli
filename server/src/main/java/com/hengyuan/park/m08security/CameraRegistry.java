package com.hengyuan.park.m08security;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.EventAccess;
import com.hengyuan.park.common.file.BizFileAccess;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 台账里加了摄像机，这里自动登记；台账里删了，这里也停用。抓拍图挂在摄像机上，能看智慧安防的人都能看；能看某个事件的人，能看这个事件的抓拍图。 */
@Component
class CameraRegistry implements BizFileAccess {
  static final String SNAPSHOT = "camera_snapshot";
  private final SecurityMapper mapper;
  private final EventAccess events;

  CameraRegistry(SecurityMapper mapper, EventAccess events) {
    this.mapper = mapper;
    this.events = events;
  }

  @Scheduled(initialDelay = 1000, fixedDelay = 60_000)
  @Transactional
  public void sync() {
    mapper.removeCameras();
    mapper.addCameras();
  }

  @Override
  public String bizType() {
    return SNAPSHOT;
  }

  @Override
  public boolean canRead(long cameraId, CurrentUser user) {
    return user.can(Permission.SECURITY_VIEW);
  }

  @Override
  public boolean canRead(long cameraId, long fileId, CurrentUser user) {
    return canRead(cameraId, user) || user.can(Permission.EVENT_VIEW)
        && mapper.eventsOfSnapshot(fileId).stream().anyMatch(id -> events.canRead(id, user));
  }
}
