package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.json.TextEnum;

/** M02 的分类，中文对照见 docs/02 第 3.3 节。 */
final class AssetCodes {
  private AssetCodes() {}

  enum UsageType implements TextEnum {
    OFFICE("办公"), RD("研发"), LAB("实验"), TRAIN("培训"), CANTEEN("食堂"), POWER("配电"), STORAGE("储能"), OTHER("其他");

    private final String text;

    UsageType(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum DeviceCategory implements TextEnum {
    AC("空调末端"), LIGHT("智能照明"), SMOKE("烟温探测器"), ENV("环境传感器"), METER("电表"), DOOR("门禁"), CAMERA("摄像机"), PERIMETER("周界探测器"),
    FAN("风机"), AHU("空气处理机组"), PUMP("水泵"), ELEVATOR("电梯"), CHARGER("充电桩"), GATE("闸机"),
    TRANSFORMER("变压器"), CABINET("配电柜"), PV_INVERTER("光伏逆变器"), BMS("电池管理系统"), PCS("储能变流器"), OTHER("其他");

    private final String text;

    DeviceCategory(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 和 M03 的显示状态一致，从 v_device_state 读。 */
  enum DisplayStatus implements TextEnum {
    ONLINE("在线"), OFFLINE("离线"), ALARM("告警"), REPAIRING("维修中"), UNKNOWN("未知");

    private final String text;

    DisplayStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 和 M04 的事件级别一致，从急到缓。 */
  enum EventLevel implements TextEnum {
    URGENT("紧急"), IMPORTANT("重要"), NORMAL("一般");

    private final String text;

    EventLevel(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }
}
