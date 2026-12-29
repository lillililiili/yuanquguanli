package com.hengyuan.park.m08security;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.file.BizFileAccess;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 台账里加了摄像机，这里自动登记；台账里删了，这里也停用。抓拍图挂在摄像机上，能看智慧安防的人都能看。 */
@Component
class CameraRegistry implements BizFileAccess {
  static final String SNAPSHOT = "camera_snapshot";
  private final SecurityMapper mapper;

  CameraRegistry(SecurityMapper mapper) {
    this.mapper = mapper;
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
}
