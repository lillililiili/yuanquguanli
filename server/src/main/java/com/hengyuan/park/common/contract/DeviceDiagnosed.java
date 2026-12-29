package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * 算法服务给一台设备打的健康度。M03 从 MQTT 主题 park/{gatewayCode}/diagnoses 收到、查过设备后发，M02 用 @EventListener 收。
 * 断网补发会乱序，收的一方只留 diagnosedAt 最新的。
 *
 * @param healthScore 0 到 100，越高越好
 * @param conclusion 写给运维看的话，没问题为 null
 */
public record DeviceDiagnosed(long deviceId, BigDecimal healthScore, String conclusion, OffsetDateTime diagnosedAt) {}
