package com.hengyuan.park.common.contract;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Fallback;

/** 还没做好的模块先用这里顶上。模块写了自己的实现，就自动换成真的，同时把这里对应的一段删掉。 */
@Configuration
class NotReady {
  @Bean
  @Fallback
  DeviceControl deviceControlNotReady() {
    return new DeviceControl() {
      @Override
      public String send(Command c) {
        throw new BizException(ErrorCode.UPSTREAM_DOWN, "设备控制还没接好");
      }

      @Override
      public void changeOpenAlarms(long deviceId, int delta) {}

      @Override
      public void changeOpenRepairs(long deviceId, int delta) {}
    };
  }
}
