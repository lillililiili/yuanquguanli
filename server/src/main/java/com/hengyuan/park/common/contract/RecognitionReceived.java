package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * 视频识别服务报来一条结果。M03 从 MQTT 主题 park/{gatewayCode}/recognitions 收到后发，M08 用 @EventListener 收。
 * 同一个 source 里 recordNo 不重复，收的一方要去重。识别到不等于是事件，达到规则才由 M08 报告警。
 *
 * @param confidencePct 0～100，没给为 null
 * @param box 目标在画面里的位置 [左, 上, 宽, 高]，都是占画面的比例 0～1；没给为 null
 * @param snapshotFileId 抓拍图，M03 已经存好，还没挂到单据上；没有为 null
 */
public record RecognitionReceived(String source, String recordNo, String cameraChannelNo, String algorithmCode,
    String resultCode, BigDecimal confidencePct, List<BigDecimal> box, Long snapshotFileId, OffsetDateTime capturedAt) {}
