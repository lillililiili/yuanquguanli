package com.hengyuan.park.common.contract;

import java.util.Map;

/** 给设备下指令，改设备的告警和维修标记。M03 提供。 */
public interface DeviceControl {
  /**
   * @param params 可以为空
   * @param reason 为什么下这条指令，必填
   * @param sourceType 由谁触发，例 STORAGE_PLAN、PEAK_STRATEGY；人直接点的填 null
   * @param idempotencyKey 同一个编号只下发一次
   */
  record Command(long deviceId, String command, Map<String, Object> params, String reason, String sourceType,
      Long sourceId, String idempotencyKey) {}

  /** 记下指令，提交事务后才真的发出去。返回指令编号，结果用 {@link CommandFinished} 通知。供配电开关会被拒绝。 */
  String send(Command command);

  /** 设备多了或少了一个没归档的事件。和改事件放在同一个事务里。 */
  void changeOpenAlarms(long deviceId, int delta);

  /** 设备多了或少了一张处理中的工单。 */
  void changeOpenRepairs(long deviceId, int delta);
}
