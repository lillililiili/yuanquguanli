package com.hengyuan.park.m01system;

import com.hengyuan.park.common.json.TextEnum;

/** 操作日志里的模块名，和页面上的叫法一致。 */
enum LogModule implements TextEnum {
  G00("公共"), M01("系统管理"), M02("数字孪生"), M03("设备接入"), M04("事件中心"), M05("工单"), M06("能源管理"),
  M07("供配电"), M08("智慧安防"), M09("通行管理"), M10("AI 助手"), M11("综合态势");

  private final String text;

  LogModule(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
