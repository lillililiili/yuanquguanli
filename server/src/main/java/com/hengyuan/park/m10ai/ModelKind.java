package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.json.TextEnum;

enum ModelKind implements TextEnum {
  DETECT("视频检测"), FORECAST("负荷预测"), DIAGNOSE("设备诊断"), CHAT("对话");

  private final String text;

  ModelKind(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
