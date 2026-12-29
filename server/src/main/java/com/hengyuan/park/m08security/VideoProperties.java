package com.hengyuan.park.m08security;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * ZLMediaKit 的地址。用环境变量 PARK_VIDEO_API_URL、PARK_VIDEO_SECRET、PARK_VIDEO_PUBLIC_URL 给，不给就是视频没接入。
 *
 * @param apiUrl 后端访问它的地址，例 http://127.0.0.1:8088
 * @param secret 它的接口密钥，播放地址也用它签名
 * @param publicUrl 浏览器访问它的地址，例 ws://127.0.0.1:8088
 */
@ConfigurationProperties("park.video")
record VideoProperties(String apiUrl, String secret, String publicUrl) {
  boolean connected() {
    return has(apiUrl) && has(secret) && has(publicUrl);
  }

  private static boolean has(String s) {
    return s != null && !s.isBlank();
  }
}
