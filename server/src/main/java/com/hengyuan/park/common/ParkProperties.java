package com.hengyuan.park.common;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** application.yml 里 park 开头的配置。 */
@ConfigurationProperties("park")
public record ParkProperties(
    boolean cookieSecure,
    Duration sessionTtl,
    Duration rememberTtl,
    int loginMaxFailures,
    Duration loginLockTime,
    String adminPassword,
    String adminPasswordFile,
    Storage storage) {

  public record Storage(String endpoint, String bucket, String accessKey, String secretKey) {}
}
