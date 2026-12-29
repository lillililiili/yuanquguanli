package com.hengyuan.park.m08security;

import com.hengyuan.park.common.json.TextEnum;

/** 安防的状态和分类，中文见 docs/02 第 3.2 节 M08 小节和第 3.3 节。 */
final class Codes {
  private Codes() {}

  /** 识别结果。类别和等级用来报告警，没有类别的只存记录。 */
  enum ResultCode implements TextEnum {
    PERSON("人员", null, null),
    VEHICLE("车辆", null, null),
    ABNORMAL("异常事件", "SECURITY", "IMPORTANT"),
    INTRUSION("周界入侵", "SECURITY", "URGENT"),
    CLIMBING("攀爬翻越", "SECURITY", "URGENT"),
    OFF_DUTY("人员离岗", "SECURITY", "IMPORTANT"),
    SLEEPING("人员睡岗", "SECURITY", "IMPORTANT"),
    CROWD("人员聚集", "SECURITY", "NORMAL"),
    TAILGATING("尾随进入", "SECURITY", "IMPORTANT"),
    NO_HELMET("未戴安全帽", "SECURITY", "NORMAL"),
    NO_MASK("未戴口罩", "SECURITY", "NORMAL"),
    SMOKE("发现烟雾", "FIRE", "URGENT"),
    FLAME("发现明火", "FIRE", "URGENT"),
    FIRE_LANE_BLOCKED("消防通道被占", "FIRE", "IMPORTANT"),
    EBIKE_IN_ELEVATOR("电动车进电梯", "FIRE", "IMPORTANT");

    private final String text;
    final String category;
    final String level;

    ResultCode(String text, String category, String level) {
      this.text = text;
      this.category = category;
      this.level = level;
    }

    @Override public String text() { return text; }
  }

  /** 和 M03 的显示状态一致，从 v_device_state 读。 */
  enum DisplayStatus implements TextEnum {
    ONLINE("在线"), OFFLINE("离线"), ALARM("告警"), REPAIRING("维修中"), UNKNOWN("未知");
    private final String text;
    DisplayStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum VideoStatus implements TextEnum {
    LIVE("有画面"), NO_STREAM("没有画面"), NOT_CONNECTED("视频未接入");
    private final String text;
    VideoStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum ZoneStatus implements TextEnum {
    NORMAL("正常"), ALARM("告警"), OFFLINE("离线"), REPAIRING("维修中"), NOT_CONNECTED("未接入");
    private final String text;
    ZoneStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum ReviewResult implements TextEnum {
    CORRECT("识别正确"), WRONG("识别错误");
    private final String text;
    ReviewResult(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum ViewType implements TextEnum {
    LIVE("实时"), PLAYBACK("回放");
    private final String text;
    ViewType(String text) { this.text = text; }
    @Override public String text() { return text; }
  }
}
