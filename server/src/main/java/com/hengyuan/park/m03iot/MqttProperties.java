package com.hengyuan.park.m03iot;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** 设备消息服务。url 为空就不连。 */
@ConfigurationProperties("park.mqtt")
record MqttProperties(String url, String username, String password, String topicPrefix) {
  boolean enabled() {
    return url != null && !url.isBlank();
  }
}
