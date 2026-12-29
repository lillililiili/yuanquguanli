package com.hengyuan.park.common.contract;

import java.time.OffsetDateTime;

/**
 * 闸机、道闸报来一次通行。M03 从 MQTT 主题 park/{gatewayCode}/passages 收到后发，M09 用 @EventListener 收。
 * 同一个 source 里 recordNo 不重复，断网补传会重发，收的一方要去重。
 *
 * @param gateCode 出入口编号
 * @param direction subjectType method result 的码见 docs/02 第 3.3 节
 * @param denyReason 没放行的原因，放行时为 null
 * @param personNo 工号；visitToken 访客二维码内容；plateNo 车牌：认出哪个填哪个，其余 null
 * @param passedAt 过闸时间，不是平台收到的时间
 */
public record PassageReceived(String source, String recordNo, String gateCode, String direction, String subjectType,
    String method, String result, String denyReason, String personNo, String visitToken, String plateNo, String spaceNo,
    OffsetDateTime passedAt) {}
