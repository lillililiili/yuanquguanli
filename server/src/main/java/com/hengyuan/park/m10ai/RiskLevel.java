package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.json.TextEnum;

enum RiskLevel implements TextEnum {
  HIGH("高"), MEDIUM("中"), LOW("低");

  private final String text;

  RiskLevel(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
